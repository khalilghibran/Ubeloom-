import { prepareDrive } from './drive.js';

const find = (id) => document.getElementById(id);
const studio = find('studio');
const video = find('camera-feed');
const source = find('camera-source');
const builtInCameras = Array.from(source.options);
const facingModes = new Map([['front', 'user'], ['rear', 'environment']]);
const localPairing = ['localhost', '127.0.0.1'].includes(window.location.hostname);
const captureButton = find('camera-button');
const importButton = find('import-button');
const phoneButton = find('phone-button');
const phonePanel = find('phone-pairing');
const phoneQr = find('phone-qr');
const phoneUrl = find('phone-url');
const cancelButton = find('cancel-button');
const approveButton = find('approve-shot');
const retakeButton = find('retake-shot');
const shotPreview = find('shot-preview');
const previewContext = shotPreview.getContext('2d');
const importInput = find('photo-files');
const countdown = find('countdown');
const cameraMessage = find('camera-message');
const downloadMessage = find('download-message');
const guestName = find('guest-name');
const downloadButton = find('download-button');
const driveButton = find('drive-button');
const driveMessage = find('drive-message');
const driveQr = find('drive-qr');
const driveQrNote = find('drive-qr-note');
const resetButton = find('reset-button');
const strip = find('strip');
const templatePicker = find('strip-template');
const context = strip.getContext('2d');
const media = navigator.mediaDevices;
const shotDots = document.querySelectorAll('.shot-dots i');
const photoWidth = 720;
const photoHeight = 332;
const shotCount = shotDots.length;
const templates = {
  classic: { title: 'Classic Ube', src: 'assets/strip.svg', ink: '#492353', caption: 'Good times, sweet bites.' },
  'market-day': { title: 'Market Day', src: 'assets/strip-market.svg', ink: '#fff6ff', caption: 'Market Day memories' },
  'golden-crunch': { title: 'Golden Crunch', src: 'assets/strip-golden.svg', ink: '#492353', caption: 'Stay golden, stay ube.' },
};

const states = {
  idle: ['Camera off', 'Enable camera', 'Ready when you are', localPairing
    ? 'Use your camera, pair a phone, or add three photos.'
    : 'Use this device’s camera or add three photos.'],
  requesting: ['Connecting', 'Connecting…', 'Connecting to your camera', 'Allow camera access if your browser asks.'],
  camera: ['Camera on'],
  shooting: ['Countdown', 'Taking photo…'],
  reviewing: ['Awaiting approval'],
  importing: ['Camera off', '', 'Preparing photos', 'Your photos are loaded locally.'],
  replacement: ['Awaiting replacement', '', 'Choose a replacement', 'The other photos will stay in your queue.'],
  pairing: ['Phone setup', 'Enable camera', 'Getting the QR code', 'Keep your phone on the same Wi-Fi as this laptop.'],
  phone: ['Phone camera', 'Enable camera', 'Your phone takes the shots', 'Photos appear as you approve them on your phone.'],
  finished: ['Strip ready', 'Enable camera', 'That’s a wrap!', 'Name and download your strip in Step 02.'],
};

let phase = 'idle';
let stream;
let operation = 0;
let listing = 0;
let shots = [];
let pendingShot;
let importQueue;
let finishedAt;
let frame;
let logo;
let phoneSession;
let driveUploader;
let driveBusy = false;
const driveUploads = new Map();
const driveSuccess = 'Uploaded to PhotoBooth_Ubeeloom. Open the project folder to find your PNG.';

function loadImage(url) {
  const image = new Image();
  image.src = url;
  return image.decode().then(() => image);
}

function setPhase(next) {
  phase = next;
  studio.dataset.phase = next;
  const [badge, label, title, note] = states[next];
  find('camera-badge').textContent = badge;
  captureButton.querySelector('span').textContent = next === 'camera' ? `Take photo ${shots.length + 1} of ${shotCount}` : label;
  const live = next === 'camera' || next === 'shooting';
  const reviewing = next === 'reviewing';
  const canStart = next === 'idle' || next === 'camera';
  const canChooseInput = canStart && !shots.length;
  const replacing = next === 'replacement';
  source.disabled = !canStart || !media?.getUserMedia;
  captureButton.disabled = !canStart || !frame || !media?.getUserMedia;
  captureButton.hidden = !canStart && next !== 'requesting' && next !== 'shooting';
  importButton.disabled = (!canChooseInput && !replacing) || !frame;
  importButton.hidden = !canChooseInput && !replacing;
  importButton.querySelector('span').textContent = replacing ? 'Choose replacement' : 'Import 3 photos';
  importInput.multiple = !replacing;
  phoneButton.disabled = !canChooseInput || !frame;
  phoneButton.hidden = !localPairing || !canChooseInput;
  phonePanel.hidden = next !== 'phone';
  cancelButton.hidden = next === 'finished' || next === 'pairing' || (next === 'idle' && !shots.length);
  cancelButton.textContent = next === 'camera' && !shots.length ? 'Turn camera off' : 'Cancel strip';
  approveButton.hidden = !reviewing;
  retakeButton.hidden = !reviewing;
  retakeButton.textContent = importQueue ? 'Replace photo' : 'Retake photo';
  downloadButton.disabled = !frame || next !== 'finished';
  resetButton.hidden = next !== 'finished';
  updateDriveControls();
  video.hidden = !live && !(reviewing && stream?.active);
  shotPreview.hidden = !reviewing;
  find('stage-empty').hidden = live || reviewing;
  countdown.hidden = next !== 'shooting';
  if (!reviewing) previewContext.clearRect(0, 0, photoWidth, photoHeight);
  if (!live && !reviewing) {
    find('stage-title').textContent = title;
    find('stage-note').textContent = next === 'idle' && shots.length ? 'Enable the camera to continue your strip.' : note;
  }
}

function renderStrip() {
  find('shot-count').textContent = `${shots.length} of ${shotCount}`;
  strip.setAttribute('aria-label', `${frame?.title || templates.classic.title} photo strip, ${shots.length} of ${shotCount} photos`);
  shotDots.forEach((dot, index) => dot.classList.toggle('filled', index < shots.length));
  if (!frame) return;

  context.drawImage(frame.image, 0, 0);
  context.save();
  context.beginPath();
  context.arc(181, 117, 72, 0, Math.PI * 2);
  context.clip();
  context.drawImage(logo, 167, 120, 814, 814, 109, 45, 144, 144);
  context.restore();

  for (const [index, shot] of shots.entries()) {
    const top = 222 + index * 357;
    context.save();
    context.beginPath();
    context.roundRect(90, top, photoWidth, photoHeight, 18);
    context.clip();
    context.drawImage(shot, 90, top);
    context.restore();
  }

  const name = guestName.value.trim();
  context.fillStyle = frame.ink;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = name ? 'bold 43px Georgia, serif' : 'italic 41px Georgia, serif';
  context.fillText(name || frame.caption, 450, 1398, 459);
}

function chooseTemplate(id) {
  const template = templates[id];
  if (!logo || !template?.image) return;
  frame = template;
  templatePicker.value = id;
  studio.dataset.template = id;
  driveMessage.textContent = driveUploads.get(frame)?.done ? driveSuccess : '';
  downloadMessage.textContent = '';
  updateDriveControls();
  renderStrip();
}

function cropPhoto(image, width, height) {
  if (!width || !height) throw new Error('No image pixels');
  const photo = document.createElement('canvas');
  photo.width = photoWidth;
  photo.height = photoHeight;
  const scale = Math.max(photoWidth / width, photoHeight / height);
  const croppedWidth = photoWidth / scale;
  const croppedHeight = photoHeight / scale;
  photo.getContext('2d').drawImage(
    image, (width - croppedWidth) / 2, (height - croppedHeight) / 2,
    croppedWidth, croppedHeight, 0, 0, photoWidth, photoHeight,
  );
  return photo;
}

async function decodePhoto(blob) {
  const bitmap = await createImageBitmap(blob);
  try {
    return cropPhoto(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

function stopTracks(feed) {
  feed?.getTracks().forEach((track) => track.stop());
}

function releaseCamera() {
  stopTracks(stream);
  stream = undefined;
  video.srcObject = null;
}

function backToIdle(message = '') {
  operation += 1;
  closePhoneSession();
  releaseCamera();
  shots = [];
  pendingShot = undefined;
  importQueue = undefined;
  setPhase('idle');
  renderStrip();
  cameraMessage.textContent = message;
}

function cameraStopped(message) {
  operation += 1;
  releaseCamera();
  if (phase !== 'reviewing') setPhase('idle');
  cameraMessage.textContent = message;
}

async function listCameras() {
  if (!media?.enumerateDevices) return;
  const request = ++listing;
  const devices = await media.enumerateDevices().catch(() => null);
  if (!devices || request !== listing) return;
  const selected = source.value;
  const cameras = devices.filter(({ kind, deviceId }) => kind === 'videoinput' && deviceId && deviceId !== 'default');
  const options = [...builtInCameras, ...cameras.map(
    ({ label, deviceId }, index) => new Option(label || `Camera ${index + 1}`, deviceId),
  )];
  source.replaceChildren(...options);
  if (options.some(({ value }) => value === selected)) source.value = selected;
}

function cameraError(error) {
  if (error.name === 'NotAllowedError') return 'Camera access was blocked. Allow it in your browser, or import three photos.';
  if (['NotFoundError', 'OverconstrainedError'].includes(error.name)) return 'Camera not found. Reconnect it, choose a different source, or import three photos.';
  if (error.name === 'NotReadableError') return 'The camera could not start. Close other apps using it and check the cable or capture card.';
  return 'Could not get a live picture. Check the camera and capture card, or import three photos.';
}

async function startCamera() {
  const request = ++operation;
  const selected = source.value;
  const facingMode = facingModes.get(selected);
  releaseCamera();
  cameraMessage.textContent = '';
  setPhase('requesting');
  let timeout;
  try {
    const feed = await media.getUserMedia({
      audio: false,
      video: {
        width: { ideal: 1920 }, height: { ideal: 1080 },
        ...(facingMode ? { facingMode: { exact: facingMode } } : {}),
        ...(selected && !facingMode ? { deviceId: { exact: selected } } : {}),
      },
    });
    if (request !== operation) {
      stopTracks(feed);
      return;
    }
    stream = feed;
    const [track] = stream.getVideoTracks();
    track.addEventListener('ended', () => {
      if (stream === feed) cameraStopped('Camera disconnected. Reconnect it to finish the strip.');
    }, { once: true });
    video.srcObject = feed;
    await Promise.race([
      video.play(),
      new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('No live picture')), 8000); }),
    ]);
    if (request !== operation) return;
    setPhase('camera');
    cameraMessage.textContent = 'Camera ready. Take a photo, then approve or retake it.';
    if (document.activeElement === document.body) captureButton.focus();
    await listCameras();
  } catch (error) {
    if (request === operation) cameraStopped(cameraError(error));
  } finally {
    clearTimeout(timeout);
  }
}

function finish(message) {
  releaseCamera();
  closePhoneSession();
  importQueue = undefined;
  finishedAt = new Date();
  setPhase('finished');
  renderStrip();
  cameraMessage.textContent = message;
  if ([document.body, approveButton, cancelButton, importButton, phoneButton, phoneUrl].includes(document.activeElement)) downloadButton.focus();
}

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function deletePairing(endpoint) {
  fetch(endpoint, { method: 'DELETE', keepalive: true }).catch(() => {});
}

function closePhoneSession() {
  if (!phoneSession) return;
  deletePairing(phoneSession);
  phoneSession = undefined;
  phoneQr.removeAttribute('src');
  phoneUrl.removeAttribute('href');
  phoneUrl.textContent = '';
}

async function startPhoneCamera() {
  const request = ++operation;
  releaseCamera();
  setPhase('pairing');
  cameraMessage.textContent = '';
  try {
    const response = await fetch('/api/pair', { method: 'POST', signal: AbortSignal.timeout(6500) });
    const pairing = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (request === operation) {
        backToIdle(pairing.error || 'To use your phone, start the booth with booth_server.py instead of the static server.');
      }
      return;
    }
    const endpoint = `/api/pair/${pairing.token}`;
    if (request !== operation) {
      deletePairing(endpoint);
      return;
    }
    phoneSession = endpoint;
    phoneUrl.href = pairing.url;
    phoneUrl.textContent = pairing.url;
    phoneQr.hidden = false;
    phoneQr.src = `${endpoint}/qr.svg`;
    setPhase('phone');
    cameraMessage.textContent = 'Waiting for the first photo from your phone.';
    if (document.activeElement === document.body) phoneUrl.focus();

    while (shots.length < shotCount) {
      const progress = await fetch(endpoint);
      if (request !== operation) return;
      if (progress.status === 410) {
        backToIdle('Phone pairing ended. Generate a new QR code to try again.');
        return;
      }
      if (!progress.ok) throw new Error();
      const { count } = await progress.json();
      while (shots.length < count && shots.length < shotCount) {
        if (request !== operation) return;
        const photo = await fetch(`${endpoint}/photo/${shots.length}`);
        if (!photo.ok) throw new Error();
        const shot = await decodePhoto(await photo.blob());
        if (request !== operation) return;
        shots.push(shot);
        renderStrip();
        cameraMessage.textContent = `Received ${shots.length} of ${shotCount} photos from your phone.`;
      }
      if (shots.length === shotCount) {
        finish('All three photos received. Your strip is ready.');
        return;
      }
      await delay(900);
      if (request !== operation) return;
    }
  } catch {
    if (request === operation) backToIdle('Phone transfer stopped. Check that the booth server is running, then pair again or import three photos.');
  }
}

function reviewShot(shot) {
  pendingShot = shot;
  previewContext.clearRect(0, 0, photoWidth, photoHeight);
  previewContext.drawImage(shot, 0, 0);
  const position = `Photo ${shots.length + 1} of ${shotCount}`;
  shotPreview.setAttribute('aria-label', `${position}, awaiting approval`);
  setPhase('reviewing');
  cameraMessage.textContent = `${position}: approve this photo or ${importQueue ? 'replace' : 'retake'} it.`;
  approveButton.focus();
}

function resolveReview(approved) {
  if (phase !== 'reviewing' || !pendingShot) return;
  const shot = pendingShot;
  pendingShot = undefined;
  if (approved) {
    shots.push(shot);
    if (shots.length === shotCount) {
      finish('All three photos approved. Your strip is ready.');
      return;
    }
    renderStrip();
    if (importQueue) {
      reviewShot(importQueue.shift());
      return;
    }
  } else if (importQueue) {
    setPhase('replacement');
    cameraMessage.textContent = `Choose a replacement for photo ${shots.length + 1}.`;
    importButton.focus();
    return;
  }

  const active = stream?.active;
  setPhase(active ? 'camera' : 'idle');
  if (!approved && active) {
    takePhoto();
    return;
  }
  cameraMessage.textContent = active
    ? `Photo ${shots.length} approved. Take the next photo when ready.`
    : 'Enable the camera to continue.';
  captureButton.focus();
}

async function takePhoto() {
  const request = ++operation;
  setPhase('shooting');
  try {
    cameraMessage.textContent = `Get ready for photo ${shots.length + 1} of ${shotCount}.`;
    for (let remaining = 3; remaining > 0; remaining -= 1) {
      countdown.textContent = remaining;
      await delay(1000);
      if (request !== operation) return;
    }
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !stream?.active) throw new Error('Camera unavailable');
    reviewShot(cropPhoto(video, video.videoWidth, video.videoHeight));
  } catch {
    cameraStopped('The live feed was interrupted. Check your camera and try again.');
  }
}

async function importPhotos() {
  const files = Array.from(importInput.files);
  importInput.value = '';
  const replacing = phase === 'replacement';
  if (!replacing && ((phase !== 'idle' && phase !== 'camera') || shots.length)) return;
  if (!files.length) return;
  if (files.length !== (replacing ? 1 : shotCount)) {
    cameraMessage.textContent = replacing ? 'Choose one replacement photo.' : `Choose exactly ${shotCount} photos in one go.`;
    return;
  }
  if (files.some(({ type, size }) => !['image/jpeg', 'image/png', 'image/webp'].includes(type) || size > 25 * 1024 * 1024)) {
    cameraMessage.textContent = 'Choose JPEG, PNG or WebP images under 25 MB each.';
    return;
  }

  const request = ++operation;
  releaseCamera();
  setPhase('importing');
  cameraMessage.textContent = 'Preparing your photos for review…';
  try {
    const imported = [];
    for (const file of files) {
      const photo = await decodePhoto(file);
      if (request !== operation) return;
      imported.push(photo);
    }
    const next = imported.shift();
    if (!replacing) importQueue = imported;
    reviewShot(next);
  } catch {
    if (request === operation) {
      setPhase(replacing ? 'replacement' : 'idle');
      cameraMessage.textContent = 'Could not open a photo. Try choosing it again as a JPEG.';
    }
  }
}

function stripFilename() {
  const slug = guestName.value.trim().normalize('NFC').toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-+|-+$/g, '') || 'guest';
  const timestamp = finishedAt.toISOString().replace(/[-:.]/g, '');
  const style = templatePicker.value === 'classic' ? '' : `${templatePicker.value}-`;
  return `ubeloom-${style}${slug}-${timestamp}.png`;
}

function stripPng() {
  return new Promise((resolve, reject) => {
    strip.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not export the strip. Try again.'));
    }, 'image/png');
  });
}

async function downloadStrip() {
  const filename = stripFilename();
  downloadMessage.textContent = '';
  try {
    const url = URL.createObjectURL(await stripPng());
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    if (phase === 'finished') downloadMessage.textContent = 'Download started.';
  } catch {
    if (phase === 'finished') downloadMessage.textContent = 'Could not export the strip. Try downloading again.';
  }
}

function updateDriveControls() {
  const uploaded = driveUploads.get(frame)?.done;
  driveButton.disabled = phase !== 'finished' || driveBusy || !!uploaded;
  driveButton.querySelector('span').textContent = uploaded ? 'Uploaded to Drive' : 'Upload to Drive';
  templatePicker.disabled = !frame || driveBusy;
  guestName.disabled = driveBusy;
  resetButton.disabled = driveBusy;
  driveQr.hidden = phase !== 'finished';
  if (driveQr.hidden) driveQr.open = false;
  driveQrNote.textContent = uploaded
    ? 'Scan to open the folder and find your uploaded strip. Google Drive permissions still apply.'
    : 'This opens the project folder. Upload your strip before looking for it there.';
}

async function uploadStrip() {
  driveBusy = true;
  updateDriveControls();
  try {
    if (!driveUploader) {
      driveMessage.textContent = 'Loading Google Drive…';
      driveUploader = await prepareDrive();
      driveMessage.textContent = 'Click Upload to Drive again to sign in and upload this strip.';
      return;
    }
    driveMessage.textContent = 'Connecting to Google Drive…';
    const upload = driveUploads.get(frame) || {};
    driveUploads.set(frame, upload);
    await driveUploader.save({
      createFile: stripPng,
      filename: stripFilename(),
      upload,
      setMessage: (message) => { driveMessage.textContent = message; },
    });
    upload.done = true;
    driveMessage.textContent = driveSuccess;
    driveQr.open = true;
  } catch (error) {
    driveMessage.textContent = error instanceof TypeError || error.name === 'TimeoutError'
      ? 'Could not reach Google Drive. Check your connection and try again, or download the PNG.'
      : error.message;
  } finally {
    driveBusy = false;
    updateDriveControls();
  }
}

captureButton.addEventListener('click', () => phase === 'camera' ? takePhoto() : startCamera());
approveButton.addEventListener('click', () => resolveReview(true));
retakeButton.addEventListener('click', () => resolveReview(false));
source.addEventListener('change', () => { if (phase === 'camera') startCamera(); });
importButton.addEventListener('click', () => importInput.click());
phoneButton.addEventListener('click', startPhoneCamera);
phoneQr.addEventListener('error', () => { phoneQr.hidden = true; });
importInput.addEventListener('change', importPhotos);
cancelButton.addEventListener('click', () => {
  const wasPhone = phase === 'phone';
  const cameraWasOn = phase === 'camera' && !shots.length;
  backToIdle(wasPhone ? 'Phone pairing closed.' : cameraWasOn ? 'Camera off.' : 'Strip canceled. No photos were saved.');
  (wasPhone ? phoneButton : captureButton.disabled ? importButton : captureButton).focus();
});
guestName.addEventListener('input', renderStrip);
templatePicker.addEventListener('change', () => chooseTemplate(templatePicker.value));
downloadButton.addEventListener('click', downloadStrip);
driveButton.addEventListener('click', uploadStrip);
resetButton.addEventListener('click', () => {
  guestName.value = '';
  downloadMessage.textContent = '';
  driveMessage.textContent = '';
  driveUploads.clear();
  backToIdle();
  (captureButton.disabled ? importButton : captureButton).focus();
});
media?.addEventListener('devicechange', listCameras);
window.addEventListener('pagehide', () => { if (phase !== 'finished') backToIdle(); });

setPhase('idle');
listCameras();
Promise.all([loadImage(templates.classic.src), loadImage('assets/ubeloom-logo.png')])
  .then(([frameImage, logoImage]) => {
    templates.classic.image = frameImage;
    logo = logoImage;
    chooseTemplate('classic');
    setPhase(phase);
    if (!media?.getUserMedia) cameraMessage.textContent = 'Camera access needs localhost or HTTPS. You can still import three photos.';
  })
  .catch(() => { cameraMessage.textContent = 'The frame could not load. Start the local server and reload the page.'; });

for (const [id, template] of Object.entries(templates)) {
  if (id === 'classic') continue;
  const option = templatePicker.querySelector(`option[value="${id}"]`);
  loadImage(template.src)
    .then((image) => {
      template.image = image;
      option.disabled = false;
    })
    .catch(() => { option.textContent = `${template.title} (unavailable)`; });
}
