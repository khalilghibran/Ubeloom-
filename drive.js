const folderId = '1fgU5bJKdpcf_bydwLtpW47M60E_Imp6B';
const folderMime = 'application/vnd.google-apps.folder';
const scope = 'https://www.googleapis.com/auth/drive.file';
const apiRoot = 'https://www.googleapis.com/drive/v3/files';

function loadScript(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Could not load Google Drive. Check your internet connection and retry.'));
    document.head.append(script);
  });
}

function selectFolder(config, accessToken) {
  return new Promise((resolve, reject) => {
    const picker = window.google.picker;
    const view = new picker.DocsView(picker.ViewId.FOLDERS)
      .setIncludeFolders(true).setSelectFolderEnabled(true).setFileIds(folderId)
      .setMode(picker.DocsViewMode.LIST);
    new picker.PickerBuilder()
      .addView(view).setOAuthToken(accessToken).setDeveloperKey(config.apiKey)
      .setAppId(config.projectNumber).setOrigin(window.location.origin)
      .setTitle('Allow Ubeloom to upload to the project folder')
      .setCallback((event) => {
        if (event.action === picker.Action.PICKED) {
          if (event.docs?.[0]?.id === folderId) resolve();
          else reject(new Error('Select the PhotoBooth_Ubeeloom project folder to continue.'));
        } else if (event.action === picker.Action.CANCEL) {
          reject(new Error('Folder selection canceled. Your strip was not uploaded.'));
        } else if (event.action === 'error') {
          reject(new Error('Google could not open the folder picker. Check the Drive setup and try again.'));
        }
      })
      .build().setVisible(true);
  });
}

export async function prepareDrive() {
  const response = await fetch('/api/drive-config');
  const config = response.ok ? await response.json().catch(() => ({})) : {};
  if (!config.clientId || !config.apiKey || !config.projectNumber) {
    throw new Error('Direct upload needs the one-time Google setup in README.md. You can still download the PNG.');
  }
  await Promise.all([
    window.google?.accounts?.oauth2 || loadScript('https://accounts.google.com/gsi/client'),
    window.gapi || loadScript('https://apis.google.com/js/api.js'),
  ]);
  if (!window.google.picker) {
    await new Promise((resolve, reject) => {
      const failed = () => reject(new Error('Google’s folder picker could not load. Check your connection and try again.'));
      window.gapi.load('picker', { callback: resolve, onerror: failed, ontimeout: failed, timeout: 10000 });
    });
  }
  return createUploader(config);
}

function createUploader(config) {
  let token;
  let expires = 0;

  function authorize() {
    if (token && Date.now() < expires) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const oauth = window.google.accounts.oauth2;
      oauth.initTokenClient({
        client_id: config.clientId,
        scope,
        include_granted_scopes: false,
        callback: (result) => {
          if (result.error || !result.access_token || !oauth.hasGrantedAllScopes(result, scope)) {
            reject(new Error('Drive access was not granted. Sign in with an account that can add files to the project folder.'));
            return;
          }
          token = result.access_token;
          expires = Date.now() + Math.max(0, Number(result.expires_in) - 30) * 1000;
          resolve();
        },
        error_callback: () => reject(new Error('Google sign-in did not finish. Allow the pop-up and try again.')),
      }).requestAccessToken({ prompt: 'select_account' });
    });
  }

  async function request(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: { ...options.headers, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(25000),
    });
    if (response.status === 401) {
      token = undefined;
      throw new Error('Google sign-in expired. Click Upload to Drive to reconnect.');
    }
    return response;
  }

  async function authorizeFolder(setMessage) {
    const url = `${apiRoot}/${folderId}?supportsAllDrives=true&fields=mimeType,capabilities(canAddChildren)`;
    let response = await request(url);
    if (response.status === 404) {
      setMessage('Select the project folder in Google’s folder picker.');
      await selectFolder(config, token);
      response = await request(url);
    }
    if (!response.ok) {
      token = undefined;
      throw new Error('Could not access the project folder. Check Google Drive setup and sign in with the right account.');
    }
    const { mimeType, capabilities } = await response.json();
    if (mimeType !== folderMime || !capabilities?.canAddChildren) {
      token = undefined;
      throw new Error('This account cannot add files to the project folder. Sign in with an account that has upload access.');
    }
  }

  async function save({ createFile, filename, upload, setMessage }) {
    await authorize();
    await authorizeFolder(setMessage);
    setMessage('Uploading your strip to the project folder…');
    if (!upload.id) {
      const ids = await request(`${apiRoot}/generateIds?count=1&space=drive`);
      if (!ids.ok) throw new Error('Google could not start the upload. Please try again.');
      [upload.id] = (await ids.json()).ids;
    }
    const boundary = `ubeloom-${crypto.randomUUID()}`;
    const metadata = JSON.stringify({ id: upload.id, name: filename, mimeType: 'image/png', parents: [folderId] });
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n`,
      `--${boundary}\r\nContent-Type: image/png\r\n\r\n`,
      await createFile(),
      `\r\n--${boundary}--\r\n`,
    ]);
    const fields = 'supportsAllDrives=true&fields=id,parents';
    let response = await request(`https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&${fields}`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    if (response.status === 409) response = await request(`${apiRoot}/${upload.id}?${fields}`);
    if (!response.ok) throw new Error('Google did not confirm the upload. Try again or download the PNG.');
    const uploaded = await response.json();
    if (uploaded.id !== upload.id || !uploaded.parents?.includes(folderId)) {
      throw new Error('Google did not confirm the file in the project folder. Check Drive before retrying.');
    }
  }

  return { save };
}
