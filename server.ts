import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { normalizeSegments } from './src/core/transcription.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

let cachedAi: GoogleGenAI | null = null;
function getErrorStatus(error: unknown): number {
  if (typeof error !== 'object' || error === null) return 0;
  const record = error as { status?: unknown; statusCode?: unknown };
  const status = Number(record.status ?? record.statusCode ?? 0);
  return Number.isFinite(status) ? status : 0;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message;
  }
  return fallback;
}

function getAiClient(): GoogleGenAI {
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build'
        }
      }
    });
  }
  return cachedAi;
}

async function runWithRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status = getErrorStatus(err);
      const retryable = status === 429 || status >= 500 || status === 0;
      if (!retryable || attempt === maxAttempts) break;
      await new Promise((r) => setTimeout(r, 700 * Math.pow(2, attempt - 1)));
    }
  }
  throw lastError;
}

async function createServer() {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '32mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/transcribe-subtitles', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(500).json({
          error:
            'Brak skonfigurowanego klucza GEMINI_API_KEY na serwerze. Dodaj klucz w Settings > Secrets.'
        });
        return;
      }

      const { audioBase64, mimeType, totalDurationSec } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        totalDurationSec?: number;
      };

      if (!audioBase64 || typeof audioBase64 !== 'string' || audioBase64.length < 32) {
        res.status(400).json({
          error: 'Nie przekazano ścieżki dźwiękowej do rozpoznania mowy.'
        });
        return;
      }

      const safeMime =
        typeof mimeType === 'string' && mimeType.startsWith('audio/') ? mimeType : 'audio/wav';
      const maxDur =
        typeof totalDurationSec === 'number' && Number.isFinite(totalDurationSec) && totalDurationSec > 0
          ? totalDurationSec
          : 600;

      const ai = getAiClient();
      const interaction = await runWithRetry(() =>
        ai.interactions.create({
          model: 'gemini-2.5-flash',
          system_instruction:
            'Jesteś precyzyjnym transkrybentem języka polskiego tworzącym napisy filmowe. ' +
            'Rozpoznaj wyłącznie faktycznie wypowiadane słowa w nagraniu w języku polskim, z poprawną polską ortografią, odmianą i znakami diakrytycznymi (ą, ć, ę, ł, ń, ó, ś, ź, ż). ' +
            'Podziel wypowiedzi na krótkie, naturalne napisy (maksymalnie 1–2 krótkie zdania, 1.2–4.5 sekundy na segment) z dokładnymi znacznikami czasu startSec i endSec w sekundach od początku nagrania. ' +
            'Jeśli w nagraniu nie ma mowy ludzkiej (tylko cisza lub muzyka instrumentalna), zwróć pustą tablicę []. Nie wymyślaj słów ani opisów muzyki w nawiasach.',
          input: [
            {
              type: 'audio',
              mime_type: safeMime,
              data: audioBase64
            },
            {
              type: 'text',
              text: `Przeanalizuj dokładnie nagranie audio o długości ${maxDur.toFixed(
                2
              )} s i wygeneruj polskie napisy z dokładnym czasem startSec oraz endSec.`
            }
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  startSec: {
                    type: 'number',
                    description: 'Czas rozpoczęcia napisu w sekundach od początku nagrania.'
                  },
                  endSec: {
                    type: 'number',
                    description: 'Czas zakończenia napisu w sekundach od początku nagrania.'
                  },
                  text: {
                    type: 'string',
                    description: 'Dokładny tekst wypowiedzi po polsku.'
                  }
                },
                required: ['startSec', 'endSec', 'text']
              }
            }
          },
          store: false
        })
      );

      const rawText = interaction.output_text?.trim() || '[]';
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        const jsonMatch = rawText.match(/\[[\s\S]*\]/);
        parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : [];
      }

      const segments = normalizeSegments(parsed, maxDur);

      res.json({ segments });
    } catch (err: unknown) {
      const status = getErrorStatus(err) || 500;
      const message = getErrorMessage(
        err,
        'Nie udało się rozpoznać mowy w języku polskim. Spróbuj ponownie.'
      );
      if (status === 403 || status === 400) {
        res.status(status).json({
          error:
            'Klucz Gemini API jest nieprawidłowy lub nieaktywny. Sprawdź konfigurację w Settings > Secrets.'
        });
        return;
      }
      if (status === 429) {
        res.status(429).json({
          error: 'Przekroczono limit zapytań Gemini API. Odczekaj chwilę i spróbuj ponownie.'
        });
        return;
      }
      res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kapi-Studio server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start Kapi-Studio server:', err);
  process.exit(1);
});
