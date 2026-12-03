const takeButton = document.getElementById('take');
const chooseButton = document.getElementById('choose');
const cameraInput = document.getElementById('camera-input');
const galleryInput = document.getElementById('gallery-input');
const review = document.getElementById('phone-review');
const preview = document.getElementById('phone-shot-preview');
const approveButton = document.getElementById('approve');
const retakeButton = document.getElementById('retake');
const status = document.getElementById('status');
const endpoint = window.location.pathname;
const total = 3;
let nextPhoto = 0;
let pendingPhoto;
let previewUrl;
let connected = false;

function clearPreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = undefined;
  pendingPhoto = undefined;
  preview.removeAttribute('src');
  review.hidden = true;
}

function ready(count) {
  clearPreview();
  connected = true;
  nextPhoto = count;
  const complete = count === total;
  takeButton.hidden = complete;
  takeButton.disabled = complete;
  chooseButton.hidden = complete;
  chooseButton.disabled = complete;
  takeButton.textContent = `Take photo ${count + 1} of ${total}`;
  status.textContent = complete
    ? 'All three photos sent. Check the strip on the laptop.'
    : `${count} of ${total} photos sent.`;
}

function ended() {
  clearPreview();
  takeButton.hidden = true;
  chooseButton.hidden = true;
  status.textContent = 'This pairing ended. Check the laptop for your strip, or scan a new QR code to try again.';
}

async function preparePhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.getContext('2d', { alpha: false }).drawImage(image, 0, 0, canvas.width, canvas.height);
    const photo = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!photo) throw new Error('No JPEG produced');
    return photo;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function sendPhoto() {
  if (!pendingPhoto || approveButton.disabled) return;
  approveButton.disabled = true;
  retakeButton.disabled = true;
  status.textContent = `Sending photo ${nextPhoto + 1}…`;
  try {
    const response = await fetch(`${endpoint}/photo/${nextPhoto}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: pendingPhoto,
      signal: AbortSignal.timeout?.(15000),
    });
    if (response.status === 410) return ended();
    if (response.status === 413 || response.status === 415) {
      ready(nextPhoto);
      status.textContent = 'The booth could not accept that photo. Try taking it again.';
      return;
    }
    if (!response.ok && response.status !== 409) throw new Error('Upload failed');
    const { count } = await response.json();
    ready(count);
    if (count < total) takeButton.focus();
  } catch {
    approveButton.disabled = false;
    approveButton.textContent = 'Retry sending photo';
    approveButton.focus();
    status.textContent = 'Could not send the photo. Check your Wi-Fi and retry.';
  }
}

async function checkPairing() {
  takeButton.disabled = true;
  status.textContent = 'Checking the connection to the booth…';
  try {
    const response = await fetch(`${endpoint}/photos`, { signal: AbortSignal.timeout?.(6500) });
    if (response.status === 410) return ended();
    if (!response.ok) throw new Error('Connection failed');
    const { count } = await response.json();
    ready(count);
  } catch {
    takeButton.disabled = false;
    takeButton.textContent = 'Retry connection';
    status.textContent = 'Could not reach the booth. Check that you’re on the same Wi-Fi as the laptop.';
  }
}

takeButton.addEventListener('click', () => {
  if (connected) cameraInput.click();
  else checkPairing();
});

chooseButton.addEventListener('click', () => galleryInput.click());
approveButton.addEventListener('click', sendPhoto);
retakeButton.addEventListener('click', () => {
  ready(nextPhoto);
  status.textContent = `Photo discarded. Take photo ${nextPhoto + 1} again or choose another.`;
  takeButton.focus();
});

async function acceptPhoto(input) {
  const [file] = input.files;
  input.value = '';
  if (!file || takeButton.disabled) return;
  takeButton.disabled = true;
  chooseButton.disabled = true;
  status.textContent = 'Preparing your photo…';
  try {
    pendingPhoto = await preparePhoto(file);
  } catch {
    ready(nextPhoto);
    status.textContent = 'Could not open that photo. Try the camera again, or choose a JPEG.';
    return;
  }
  previewUrl = URL.createObjectURL(pendingPhoto);
  preview.src = previewUrl;
  preview.alt = `Photo ${nextPhoto + 1} of ${total}, awaiting approval`;
  takeButton.hidden = true;
  chooseButton.hidden = true;
  approveButton.disabled = false;
  retakeButton.disabled = false;
  approveButton.textContent = 'Approve & send';
  review.hidden = false;
  status.textContent = `Review photo ${nextPhoto + 1} of ${total} before sending.`;
  approveButton.focus();
}

cameraInput.addEventListener('change', () => acceptPhoto(cameraInput));
galleryInput.addEventListener('change', () => acceptPhoto(galleryInput));
checkPairing();
