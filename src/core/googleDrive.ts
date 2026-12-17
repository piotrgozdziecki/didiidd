import type { ProjectState } from '../types/project';
import {
  migrateProjectToLatest,
  sanitizeProjectForStorage
} from './timelineEngine';
import { urlRegistry } from './storage';

const GOOGLE_IDENTITY_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DRIVE_SCOPE = `openid email profile ${DRIVE_FILE_SCOPE}`;
// Client IDs are public identifiers in browser OAuth flows; never place a client secret here.
export const GOOGLE_OAUTH_CLIENT_ID =
  import.meta.env?.VITE_GOOGLE_CLIENT_ID?.trim() ||
  '779943838263-hpr8m4v4ft39r11eggcsv52evqtgbao8.apps.googleusercontent.com';
const PROJECT_FORMAT = 'kapi-studio-drive-project';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
let googleScriptPromise: Promise<void> | null = null;

export interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

export interface GoogleIdentity {
  email?: string;
  name?: string;
  picture?: string;
}

export interface GoogleDriveProject {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

export interface DriveMediaFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  modifiedTime?: string;
  thumbnailLink?: string;
  webViewLink?: string;
}

export class DriveApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'DriveApiError';
    this.status = status;
  }
}

interface DriveFile {
  id: string;
  name: string;
  mimeType?: string;
  modifiedTime?: string;
  webViewLink?: string;
  thumbnailLink?: string;
  size?: string;
  appProperties?: Record<string, string>;
}

interface DriveListResponse {
  files?: DriveFile[];
  nextPageToken?: string;
}

interface DriveTokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}

interface GoogleIdentityLibrary {
  accounts: {
    oauth2: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        include_granted_scopes?: boolean;
        callback: (response: GoogleTokenResponse) => void;
        error_callback?: (error: { type?: string; message?: string }) => void;
      }): DriveTokenClient;
      hasGrantedAllScopes?(response: GoogleTokenResponse, firstScope: string, ...restScopes: string[]): boolean;
      revoke?(token: string, callback: () => void): void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityLibrary;
  }
}

export function isGoogleDriveConfigured(): boolean {
  return Boolean(GOOGLE_OAUTH_CLIENT_ID);
}

/** Checks the Drive file scope returned by Google before enabling Drive operations. */
export function hasGoogleDriveFileScope(scope?: string): boolean {
  return Boolean(scope?.split(/\s+/).includes(DRIVE_FILE_SCOPE));
}

export async function loadGoogleIdentityScript(): Promise<void> {
  if (window.google?.accounts?.oauth2) return;

  if (!googleScriptPromise) {
    googleScriptPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[data-kapi-google-identity="true"]'
      );
      const script = existing || document.createElement('script');

      const onLoad = () => resolve();
      const onError = () => {
        script.remove();
        reject(new Error('Nie udało się załadować logowania Google.'));
      };
      script.addEventListener('load', onLoad, { once: true });
      script.addEventListener('error', onError, { once: true });

      if (!existing) {
        script.src = GOOGLE_IDENTITY_URL;
        script.async = true;
        script.defer = true;
        script.dataset.kapiGoogleIdentity = 'true';
        document.head.appendChild(script);
      }
    }).catch((error) => {
      googleScriptPromise = null;
      throw error;
    });
  }

  await googleScriptPromise;
  if (!window.google?.accounts?.oauth2) {
    googleScriptPromise = null;
    throw new Error('Biblioteka logowania Google nie jest dostępna w tej przeglądarce.');
  }
}

export function requestGoogleDriveAccessToken(clientId: string): Promise<{
  accessToken: string;
  expiresAt: number;
}> {
  return new Promise((resolve, reject) => {
    const oauth = window.google?.accounts?.oauth2;
    if (!oauth) {
      reject(new Error('Logowanie Google nie jest jeszcze gotowe. Zamknij okno i spróbuj ponownie.'));
      return;
    }

    const client = oauth.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      include_granted_scopes: true,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new Error(response.error_description || response.error || 'Google nie przyznało dostępu do Dysku.'));
          return;
        }

        const hasDrivePermission = oauth.hasGrantedAllScopes
          ? oauth.hasGrantedAllScopes(response, DRIVE_FILE_SCOPE)
          : hasGoogleDriveFileScope(response.scope);
        if (!hasDrivePermission) {
          reject(new Error('Nie przyznano uprawnienia Google Drive (drive.file). Zaloguj się ponownie i zaakceptuj dostęp do plików Kapi-Studio.'));
          return;
        }

        const lifetime = Math.max(60, Number(response.expires_in) || 3600);
        resolve({
          accessToken: response.access_token,
          expiresAt: Date.now() + lifetime * 1000 - 60_000
        });
      },
      error_callback: (error) => {
        reject(new Error(error.message || 'Nie udało się rozpocząć logowania Google.'));
      }
    });

    // This call is made directly from the Connect button handler to preserve the popup gesture.
    client.requestAccessToken();
  });
}

export async function fetchGoogleIdentity(accessToken: string): Promise<GoogleIdentity> {
  const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` }
  });
  if (!response.ok) throw new Error('Nie udało się pobrać informacji o koncie Google.');
  return (await response.json()) as GoogleIdentity;
}

function googleErrorMessage(status: number, message: string): string {
  if (status === 401) return 'Sesja Google wygasła. Połącz konto ponownie.';
  if (status === 403) return 'Google odmówiło dostępu. Sprawdź uprawnienia Drive API i zakres drive.file.';
  if (status === 404) return 'Nie znaleziono pliku na Dysku Google.';
  if (status === 507) return 'Na Dysku Google może brakować miejsca.';
  return message || `Błąd Dysku Google (${status}).`;
}

async function driveJson<T>(
  path: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const response = await fetch(`${DRIVE_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init.headers || {})
    }
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    let message = body;
    try {
      const parsed = JSON.parse(body);
      message = parsed?.error?.message || body;
    } catch {
      // Keep the text response for useful diagnostics.
    }
    throw new DriveApiError(response.status, googleErrorMessage(response.status, message));
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

async function driveBlob(fileId: string, accessToken: string): Promise<Blob> {
  const response = await fetch(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new DriveApiError(response.status, googleErrorMessage(response.status, body));
  }
  return response.blob();
}

/** Reads every page so large projects are not silently truncated at 100 files. */
async function listDriveFiles(
  query: string,
  accessToken: string,
  fields: string,
  orderBy?: string,
  pageSize = 100
): Promise<DriveFile[]> {
  const params = new URLSearchParams({
    q: query,
    pageSize: String(pageSize),
    fields: `nextPageToken,files(${fields})`
  });
  if (orderBy) params.set('orderBy', orderBy);

  const allFiles: DriveFile[] = [];
  let pageToken: string | undefined;

  do {
    if (pageToken) params.set('pageToken', pageToken);
    else params.delete('pageToken');

    const result = await driveJson<DriveListResponse>(`/files?${params.toString()}`, accessToken);
    allFiles.push(...(result.files || []));
    pageToken = result.nextPageToken;
  } while (pageToken);

  return allFiles;
}

/** Runs a bounded number of async tasks while preserving the original result order. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  const limit = Math.max(1, Math.min(items.length || 1, Math.floor(concurrency) || 1));
  let nextIndex = 0;
  let hasError = false;
  let firstError: unknown;

  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!hasError) {
      const index = nextIndex++;
      if (index >= items.length) return;
      try {
        results[index] = await mapper(items[index], index);
      } catch (error) {
        if (!hasError) {
          hasError = true;
          firstError = error;
        }
        return;
      }
    }
  });

  // Wait for every in-flight task before surfacing a failure so callers can clean up safely.
  await Promise.all(workers);
  if (hasError) throw firstError;
  return results;
}

async function listFolderContents(folderId: string, accessToken: string): Promise<DriveFile[]> {
  return listDriveFiles(
    `'${folderId}' in parents and trashed = false`,
    accessToken,
    'id,name,mimeType,size,modifiedTime,appProperties',
    'name'
  );
}

async function findOrCreateProjectFolder(
  project: ProjectState,
  accessToken: string
): Promise<DriveFile> {
  const projectId = project.id.replace(/'/g, "\\'");
  const query = encodeURIComponent(
    `trashed = false and mimeType = '${FOLDER_MIME}' and appProperties has { key = 'kapiStudio' and value = 'project' } and appProperties has { key = 'kapiProjectId' and value = '${projectId}' }`
  );
  const found = await driveJson<DriveListResponse>(
    `/files?q=${query}&pageSize=10&orderBy=modifiedTime desc&fields=files(id,name,mimeType,modifiedTime,appProperties)`,
    accessToken
  );
  if (found.files?.[0]) return found.files[0];

  return driveJson<DriveFile>('/files?fields=id,name,mimeType,modifiedTime,appProperties', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      name: `Kapi-Studio — ${project.name}`,
      mimeType: FOLDER_MIME,
      appProperties: {
        kapiStudio: 'project',
        kapiProjectId: project.id
      }
    })
  });
}

async function getBlobFromSource(
  file: File | undefined,
  objectUrl: string | undefined,
  fileName: string
): Promise<Blob> {
  if (file instanceof Blob && file.size > 0) return file;
  if (!objectUrl) {
    throw new Error(`Brak lokalnego pliku „${fileName}”. Nie zapisano projektu na Dysku, aby uniknąć niepełnej kopii.`);
  }

  const response = await fetch(objectUrl);
  if (!response.ok) {
    throw new Error(`Nie udało się odczytać pliku „${fileName}" z lokalnej pamięci.`);
  }
  const blob = await response.blob();
  if (blob.size === 0) throw new Error(`Plik „${fileName}” jest pusty.`);
  return blob;
}

async function uploadDriveFile(
  folderId: string,
  assetKey: string,
  fileName: string,
  mimeType: string,
  blob: Blob,
  accessToken: string,
  existingFile?: DriveFile
): Promise<DriveFile> {
  const metadata = {
    name: fileName,
    mimeType,
    parents: existingFile ? undefined : [folderId],
    appProperties: {
      kapiStudio: 'asset',
      kapiAssetKey: assetKey
    }
  };
  const fields = 'id,name,mimeType,size,modifiedTime,appProperties';

  // Use resumable uploads for larger video/audio assets. This avoids buffering
  // a huge multipart body and follows Drive's recommended large-file flow.
  if (blob.size > 5 * 1024 * 1024) {
    const sessionUrl = existingFile
      ? `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(existingFile.id)}?uploadType=resumable&fields=${fields}`
      : `${DRIVE_UPLOAD_API}/files?uploadType=resumable&fields=${fields}`;
    const sessionResponse = await fetch(sessionUrl, {
      method: existingFile ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': mimeType,
        'X-Upload-Content-Length': String(blob.size)
      },
      body: JSON.stringify(metadata)
    });
    if (!sessionResponse.ok) {
      const body = await sessionResponse.text().catch(() => '');
      throw new Error(googleErrorMessage(sessionResponse.status, body));
    }
    const uploadUrl = sessionResponse.headers.get('Location');
    if (!uploadUrl) throw new Error('Google Drive nie zwrócił adresu sesji przesyłania pliku.');

    // The resumable session URI is the upload capability returned by Drive.
    // The access token is required when creating the session, not on this data PUT.
    const uploadResponse = await fetch(uploadUrl, {
      method: 'PUT',
      body: blob
    });
    if (!uploadResponse.ok) {
      const body = await uploadResponse.text().catch(() => '');
      throw new Error(googleErrorMessage(uploadResponse.status, body));
    }
    return (await uploadResponse.json()) as DriveFile;
  }

  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', blob, fileName);

  const endpoint = existingFile
    ? `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(existingFile.id)}?uploadType=multipart&fields=${fields}`
    : `${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=${fields}`;

  const response = await fetch(endpoint, {
    method: existingFile ? 'PATCH' : 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    let message = body;
    try {
      message = JSON.parse(body)?.error?.message || body;
    } catch {
      // Keep raw message.
    }
    throw new Error(googleErrorMessage(response.status, message));
  }
  return (await response.json()) as DriveFile;
}

export async function listKapiDriveProjects(accessToken: string): Promise<GoogleDriveProject[]> {
  const files = await listDriveFiles(
    `trashed = false and mimeType = '${FOLDER_MIME}' and appProperties has { key = 'kapiStudio' and value = 'project' }`,
    accessToken,
    'id,name,modifiedTime,webViewLink',
    'modifiedTime desc'
  );
  return files.map((file) => ({
    id: file.id,
    name: file.name,
    modifiedTime: file.modifiedTime,
    webViewLink: file.webViewLink
  }));
}

export async function findExistingProjectFolder(
  projectId: string,
  accessToken: string
): Promise<GoogleDriveProject | null> {
  const escapedId = projectId.replace(/'/g, "\\'");
  const query = encodeURIComponent(
    `trashed = false and mimeType = '${FOLDER_MIME}' and appProperties has { key = 'kapiStudio' and value = 'project' } and appProperties has { key = 'kapiProjectId' and value = '${escapedId}' }`
  );
  const found = await driveJson<DriveListResponse>(
    `/files?q=${query}&pageSize=1&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime,webViewLink)`,
    accessToken
  );
  const first = found.files?.[0];
  if (!first) return null;
  return {
    id: first.id,
    name: first.name,
    modifiedTime: first.modifiedTime,
    webViewLink: first.webViewLink
  };
}

export async function trashDriveProject(folderId: string, accessToken: string): Promise<void> {
  await driveJson<DriveFile>(`/files/${encodeURIComponent(folderId)}?fields=id`, accessToken, {
    method: 'PATCH',
    body: JSON.stringify({ trashed: true })
  });
}

export async function listDriveMediaFiles(
  accessToken: string,
  searchQuery = ''
): Promise<DriveMediaFile[]> {
  const mediaFilter =
    "trashed = false and (mimeType contains 'video/' or mimeType contains 'image/' or mimeType contains 'audio/')";
  const cleaned = searchQuery.trim().replace(/['\\]/g, ' ').trim();
  const query = cleaned
    ? `${mediaFilter} and name contains '${cleaned}'`
    : mediaFilter;

  const params = new URLSearchParams({
    q: query,
    pageSize: '40',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,mimeType,size,modifiedTime,thumbnailLink,webViewLink)'
  });

  const result = await driveJson<DriveListResponse>(`/files?${params.toString()}`, accessToken);
  return (result.files || []).map((file) => ({
    id: file.id,
    name: file.name,
    mimeType: file.mimeType || 'application/octet-stream',
    sizeBytes: Number(file.size || 0),
    modifiedTime: file.modifiedTime,
    thumbnailLink: file.thumbnailLink,
    webViewLink: file.webViewLink
  }));
}

export async function downloadDriveMediaFile(
  file: DriveMediaFile,
  accessToken: string
): Promise<File> {
  const blob = await driveBlob(file.id, accessToken);
  return new File([blob], file.name, {
    type: file.mimeType || blob.type || 'application/octet-stream'
  });
}

export async function saveProjectToGoogleDrive(
  project: ProjectState,
  accessToken: string
): Promise<GoogleDriveProject> {
  const folder = await findOrCreateProjectFolder(project, accessToken);
  const existingFiles = await listFolderContents(folder.id, accessToken);
  const existingByKey = new Map(
    existingFiles
      .filter((file) => file.appProperties?.kapiAssetKey)
      .map((file) => [file.appProperties!.kapiAssetKey, file])
  );
  const assets: Array<{
    key: string;
    fileId: string;
    name: string;
    mimeType: string;
  }> = [];

  for (const clip of project.mediaLibrary) {
    const blob = await getBlobFromSource(clip.file, clip.objectUrl, clip.name);
    const mimeType = clip.mimeType || blob.type || 'application/octet-stream';
    const uploaded = await uploadDriveFile(
      folder.id,
      `clip:${clip.id}`,
      clip.name,
      mimeType,
      blob,
      accessToken,
      existingByKey.get(`clip:${clip.id}`)
    );
    assets.push({
      key: `clip:${clip.id}`,
      fileId: uploaded.id,
      name: clip.name,
      mimeType
    });
  }

  const allAudioTracks = Array.from(
    new Map(
      [...project.sequences.flatMap((sequence) => sequence.audioTracks), ...project.audioTracks]
        .map((track) => [track.id, track])
    ).values()
  );

  for (const track of allAudioTracks) {
    const matchingClip = project.mediaLibrary.find(
      (clip) => clip.type === 'audio' &&
        ((track.mediaClipId && clip.id === track.mediaClipId) ||
          (track.objectUrl && clip.objectUrl === track.objectUrl) ||
          (track.file && clip.file === track.file))
    );

    if (matchingClip) {
      const matchedAsset = assets.find((asset) => asset.key === `clip:${matchingClip.id}`);
      if (matchedAsset) {
        assets.push({
          key: `audio:${track.id}`,
          fileId: matchedAsset.fileId,
          name: track.name,
          mimeType: matchedAsset.mimeType
        });
        continue;
      }
    }

    const blob = await getBlobFromSource(track.file, track.objectUrl, track.name);
    const mimeType = track.file?.type || blob.type || 'audio/wav';
    const uploaded = await uploadDriveFile(
      folder.id,
      `audio:${track.id}`,
      track.name,
      mimeType,
      blob,
      accessToken,
      existingByKey.get(`audio:${track.id}`)
    );
    assets.push({
      key: `audio:${track.id}`,
      fileId: uploaded.id,
      name: track.name,
      mimeType
    });
  }

  const payload = {
    format: PROJECT_FORMAT,
    version: 1,
    savedAt: new Date().toISOString(),
    project: sanitizeProjectForStorage(project),
    assets
  };
  const jsonBlob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const savedManifest = await uploadDriveFile(
    folder.id,
    'project',
    'kapi-studio-project.json',
    'application/json',
    jsonBlob,
    accessToken,
    existingByKey.get('project')
  );

  // Keep the folder name in sync with the current project title.
  await driveJson<DriveFile>(`/files/${encodeURIComponent(folder.id)}?fields=id,name`, accessToken, {
    method: 'PATCH',
    body: JSON.stringify({ name: `Kapi-Studio — ${project.name}` })
  });

  return {
    id: folder.id,
    name: `Kapi-Studio — ${project.name}`,
    modifiedTime: savedManifest.modifiedTime || new Date().toISOString()
  };
}

export async function loadProjectFromGoogleDrive(
  folderId: string,
  accessToken: string
): Promise<ProjectState> {
  const files = await listFolderContents(folderId, accessToken);
  const manifestFile = files.find((file) => file.appProperties?.kapiAssetKey === 'project');
  if (!manifestFile) throw new Error('Ten folder nie zawiera kopii projektu Kapi-Studio.');

  const manifestBlob = await driveBlob(manifestFile.id, accessToken);
  const payload = JSON.parse(await manifestBlob.text()) as {
    format?: string;
    project?: unknown;
    assets?: Array<{ key: string; fileId: string; name: string; mimeType: string }>;
  };
  if (payload.format !== PROJECT_FORMAT || !payload.project) {
    throw new Error('Plik na Dysku nie jest poprawną kopią projektu Kapi-Studio.');
  }

  const project = migrateProjectToLatest(payload.project);
  if (!project) throw new Error('Nie udało się odczytać struktury projektu.');

  const assets = new Map((payload.assets || []).map((asset) => [asset.key, asset]));
  const fileCache = new Map<string, { file: File; objectUrl: string }>();
  const pendingFileLoads = new Map<string, Promise<{ file: File; objectUrl: string }>>();

  const loadAsset = async (key: string) => {
    const asset = assets.get(key);
    if (!asset) return undefined;
    const cached = fileCache.get(asset.fileId);
    if (cached) return cached;

    const pending = pendingFileLoads.get(asset.fileId);
    if (pending) return pending;

    const loading = (async () => {
      const blob = await driveBlob(asset.fileId, accessToken);
      const file = new File([blob], asset.name, {
        type: asset.mimeType || blob.type || 'application/octet-stream'
      });
      const objectUrl = urlRegistry.create(file);
      const result = { file, objectUrl };
      fileCache.set(asset.fileId, result);
      return result;
    })();
    pendingFileLoads.set(asset.fileId, loading);
    try {
      return await loading;
    } finally {
      pendingFileLoads.delete(asset.fileId);
    }
  };

  try {
    const mediaLibrary = await mapWithConcurrency(
      project.mediaLibrary,
      3,
      async (clip) => {
        const loaded = await loadAsset(`clip:${clip.id}`);
        if (!loaded) return clip;
        return {
          ...clip,
          file: loaded.file,
          objectUrl: loaded.objectUrl,
          thumbnailUrl: clip.type === 'image' ? loaded.objectUrl : clip.thumbnailUrl
        };
      }
    );

    const allAudioTracks = Array.from(
      new Map(
        [...project.audioTracks, ...project.sequences.flatMap((sequence) => sequence.audioTracks)]
          .map((track) => [track.id, track])
      ).values()
    );
    const restoredAllAudio = await mapWithConcurrency(
      allAudioTracks,
      3,
      async (track) => {
        const loaded = await loadAsset(`audio:${track.id}`);
        if (!loaded) return track;
        return { ...track, file: loaded.file, objectUrl: loaded.objectUrl };
      }
    );

    const audioById = new Map(restoredAllAudio.map((track) => [track.id, track]));
    const audioTracks = project.audioTracks.map((track) => audioById.get(track.id) || track);
    const sequences = project.sequences.map((sequence) => ({
      ...sequence,
      audioTracks: sequence.audioTracks.map((track) => audioById.get(track.id) || track)
    }));

    return {
      ...project,
      mediaLibrary,
      audioTracks,
      sequences
    };
  } catch (error) {
    fileCache.forEach((entry) => urlRegistry.release(entry.objectUrl));
    fileCache.clear();
    throw error;
  }
}

export interface DriveExportUploadResult {
  fileId: string;
  fileName: string;
  folderName: string;
  webViewLink?: string;
}

const EXPORTS_FOLDER_NAME = 'Kapi-Studio — Eksporty';

async function findOrCreateExportsFolder(accessToken: string): Promise<DriveFile> {
  const query = encodeURIComponent(
    `trashed = false and mimeType = '${FOLDER_MIME}' and appProperties has { key = 'kapiStudio' and value = 'exports' }`
  );
  const found = await driveJson<DriveListResponse>(
    `/files?q=${query}&pageSize=5&orderBy=modifiedTime desc&fields=files(id,name,mimeType,modifiedTime)`,
    accessToken
  );
  if (found.files?.[0]) return found.files[0];

  return driveJson<DriveFile>('/files?fields=id,name,mimeType,modifiedTime', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      name: EXPORTS_FOLDER_NAME,
      mimeType: FOLDER_MIME,
      appProperties: {
        kapiStudio: 'exports'
      }
    })
  });
}

export async function findExportedVideoInDrive(
  fileName: string,
  accessToken: string
): Promise<{ id: string; name: string; webViewLink?: string } | null> {
  const folder = await findOrCreateExportsFolder(accessToken);
  const escapedName = fileName.replace(/['\\]/g, '\\$&');
  const query = encodeURIComponent(
    `'${folder.id}' in parents and trashed = false and name = '${escapedName}'`
  );
  const found = await driveJson<DriveListResponse>(
    `/files?q=${query}&pageSize=1&orderBy=modifiedTime desc&fields=files(id,name,webViewLink)`,
    accessToken
  );
  const existing = found.files?.[0];
  return existing ? { id: existing.id, name: existing.name, webViewLink: existing.webViewLink } : null;
}

function uploadBlobToResumableUri(
  uploadUrl: string,
  blob: Blob,
  mimeType: string,
  onProgress?: (pct: number) => void
): Promise<DriveFile> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', uploadUrl);
    if (mimeType) {
      xhr.setRequestHeader('Content-Type', mimeType);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          onProgress?.(100);
          resolve(JSON.parse(xhr.responseText) as DriveFile);
        } catch {
          reject(new Error('Google Drive zwróciło nieprawidłową odpowiedź po przesłaniu wideo.'));
        }
        return;
      }
      reject(new DriveApiError(xhr.status, googleErrorMessage(xhr.status, xhr.responseText || '')));
    };

    xhr.onerror = () => {
      reject(new Error('Błąd sieci podczas przesyłania pliku wideo na Dysk Google.'));
    };

    xhr.send(blob);
  });
}

export async function uploadExportedVideoToDrive(options: {
  blob: Blob;
  fileName: string;
  mimeType: string;
  projectName: string;
  accessToken: string;
  existingFileId?: string;
  onProgress?: (pct: number) => void;
}): Promise<DriveExportUploadResult> {
  const { blob, fileName, mimeType, projectName, accessToken, existingFileId, onProgress } = options;
  const safeMime = mimeType || blob.type || 'video/webm';
  const folder = await findOrCreateExportsFolder(accessToken);
  const fields = 'id,name,mimeType,size,modifiedTime,webViewLink';

  const metadata = {
    name: fileName,
    mimeType: safeMime,
    ...(existingFileId ? {} : { parents: [folder.id] }),
    appProperties: {
      kapiStudio: 'exported_video',
      kapiProjectName: projectName.slice(0, 100)
    }
  };

  onProgress?.(2);

  const sessionUrl = existingFileId
    ? `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(existingFileId)}?uploadType=resumable&fields=${fields}`
    : `${DRIVE_UPLOAD_API}/files?uploadType=resumable&fields=${fields}`;

  const sessionResponse = await fetch(sessionUrl, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': safeMime,
      'X-Upload-Content-Length': String(blob.size)
    },
    body: JSON.stringify(metadata)
  });

  if (!sessionResponse.ok) {
    const body = await sessionResponse.text().catch(() => '');
    let message = body;
    try {
      message = JSON.parse(body)?.error?.message || body;
    } catch {
      // Keep raw text.
    }
    throw new DriveApiError(sessionResponse.status, googleErrorMessage(sessionResponse.status, message));
  }

  const uploadUrl = sessionResponse.headers.get('Location');
  if (!uploadUrl) {
    throw new Error('Google Drive nie zwróciło adresu sesji przesyłania wideo.');
  }

  const uploaded = await uploadBlobToResumableUri(uploadUrl, blob, safeMime, onProgress);

  return {
    fileId: uploaded.id,
    fileName: uploaded.name || fileName,
    folderName: folder.name || EXPORTS_FOLDER_NAME,
    webViewLink:
      uploaded.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(uploaded.id)}/view`
  };
}

