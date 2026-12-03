# Ubeloom Photo Booth

A booth for the Ubeloom university project. It makes a 900 × 1560 PNG strip with the supplied mascot logo, three approved photos, and an optional guest name. Choose **Classic Ube**, **Market Day**, or **Golden Crunch** in Step 02; changing the frame keeps the same photos and name. Local use needs no account or build step, and uploads never happen automatically.

To use a frame outside the booth, place a blank [Classic Ube PNG](assets/ubeloom-frame-template.png), [Market Day PNG](assets/ubeloom-market-day-template.png), or [Golden Crunch PNG](assets/ubeloom-golden-crunch-template.png) over three images in your editor. The photo windows are transparent, and the label is blank for a name or caption.

## Run locally

On Windows, open this project folder in File Explorer, type `powershell` in the address bar, and press Enter. Use Windows Python for the phone option, not a server started inside WSL.

If the project is in WSL, stop its running server with Ctrl+C and run `wslpath -w "$PWD"` from the project folder. Copy the resulting path into **Windows PowerShell** with `Set-Location -LiteralPath 'PASTE_PATH_HERE'`, then run:

```powershell
py -m pip install -r requirements.txt
py booth_server.py
```

Replace `py` with `python3` on macOS or Linux, or with `python` on Windows if that is your Python command. The install is only needed once for QR generation. If you want to use only the webcam or file picker, you can skip the install and run the server. Keep the terminal open and visit `http://localhost:8000` on the laptop in Chrome or Edge. Press Ctrl+C to stop; if the port is already in use, stop the old server first. Google Drive and the menu need internet; local shots and phone transfers do not.

1. Click **Enable camera** and grant permission. Select a webcam or USB capture device under **Camera source**. Click **Take photo 1 of 3** for a three-second countdown. Check the preview and choose **Approve photo** or **Retake photo**. Repeat for all three. **Import 3 photos** queues three JPEG, PNG, or WebP files for the same approval, with the option to replace one file at a time.
2. After approving all three photos, choose a frame and add a name if you want it on the strip and in the filename. Click **Download PNG** to save directly. Download before refreshing or starting a new strip; the booth does not retain the photos between sessions.
3. To send the PNG to Drive, use **Upload to Drive** after the one-time setup below, or download it and drag it into **Open project folder**. Guests can scan **Get the Drive QR** to open the folder with their phone. The QR does not upload the PNG or change folder permissions.

## Deploy to Vercel and use an iPad

From the project folder on a computer with Node.js installed, run `npx vercel --prod` and follow the sign-in and project prompts. Or import the repository in Vercel, select the project folder as the root, and use the **Other** framework preset. The included config runs `node build-vercel.mjs` and publishes only `dist/`; no Python server runs on Vercel.

Open the deployed **HTTPS URL** directly in Safari on the iPad, not in an embedded preview. In Step 01, choose **Front / selfie camera** or **Rear camera**, tap **Enable camera**, and allow access. Take and approve one photo at a time. If the camera is blocked, check the site's Camera permission in Safari or use **Import 3 photos**.

The Vercel version uses the camera on the device running the page. The phone-to-laptop QR feature uses a local Python server and is not included on Vercel. For optional Drive uploads from Vercel, add the three variables below as Vercel project environment variables, add the exact production HTTPS origin to the Google OAuth client's authorized JavaScript origins, and redeploy. Only the web client ID, Picker API key, and project number are published to the browser; never enter the OAuth client secret.

## Use a phone over Wi-Fi

1. Connect the laptop and phone to the **same trusted Wi-Fi**. On the laptop, click **Use phone via QR** and scan the code with your phone’s camera. Open the link in Safari or Chrome if the scanner’s in-app browser does not open the camera.
2. On the phone page, tap **Take photo** or **Choose from Photo Library**. Check the preview and tap **Approve & send**, or discard it and try again. Repeat for each of the three shots. Only approved photos fill the strip on the laptop.
3. Enter a name and download the finished strip on the laptop. This mode sends still photos only; it does not mirror a live preview or let the laptop trigger the phone shutter.

If the phone can’t open the link, check that the printed **Phone Wi-Fi address** is your laptop’s Wi-Fi IPv4 address (`ipconfig` on Windows). A WSL NAT address is not your laptop’s Wi-Fi address. Start the server with Windows Python instead, then scan a fresh code. If Windows picked the wrong adapter, restart Windows Python with `py booth_server.py --lan-ip YOUR_WIFI_IPV4`. If Windows Firewall prompts, allow Python on **Private networks** only. Campus or guest networks may block devices from reaching each other; use a trusted hotspot or private router instead. If Safari or Chrome tries to turn the address into HTTPS, use the exact `http://` address displayed on the laptop.

The pairing link expires after 10 minutes and closes when you cancel, start another pairing, or receive the full strip. The server holds at most three photos in memory and does not write them to disk. Phone transfers are **not encrypted** on the local network; do not use public Wi-Fi or expose this port to the internet.

## Upload directly to Google Drive

**Upload to Drive** sends the finished PNG to [PhotoBooth_Ubeeloom](https://drive.google.com/drive/folders/1fgU5bJKdpcf_bydwLtpW47M60E_Imp6B). The phone never signs in or uploads to Google. Keep the project folder restricted and upload only with the guests’ permission.

One-time Google setup:

1. In [Google Cloud Console](https://console.cloud.google.com/), create or select a project. Enable **Google Drive API** and **Google Picker API**. Copy the **project number**, not the project ID.
2. Set up Google Auth Platform. If the app is in **Testing**, add the Google account that can upload to the folder as a test user. Under **Data Access**, add `https://www.googleapis.com/auth/drive.file`.
3. Create a **Web application** OAuth client with authorized JavaScript origins `http://localhost` and `http://localhost:8000`. Create an API key for Picker and restrict it to **Google Picker API**. If using website restrictions for the key, Google Picker also needs `https://docs.google.com/*`. Do not enter or share the OAuth client secret.
4. In the same Windows PowerShell window you’ll use to run the booth, set the three values and restart the server:

```powershell
$env:UBELOOM_DRIVE_CLIENT_ID = 'YOUR_WEB_OAUTH_CLIENT_ID'
$env:UBELOOM_DRIVE_API_KEY = 'YOUR_PICKER_API_KEY'
$env:UBELOOM_DRIVE_PROJECT_NUMBER = 'YOUR_GOOGLE_CLOUD_PROJECT_NUMBER'
py booth_server.py
```

Open `http://localhost:8000` on the laptop. Finish a strip and add the guest name, then click **Upload to Drive**. The first click loads Google’s libraries; click again to sign in, and select **PhotoBooth_Ubeeloom** if Picker asks. Later strips can upload with one click while the same tab is authorized. Access tokens stay in the browser tab, and the app asks for access only to selected or app-created Drive files. The local download remains available if setup, sign-in, or internet is unavailable.

## Connect a Fujifilm

Check the model printed on the camera before buying a cable or capture card. If it says **Fujifilm X-A5**, Fujifilm documents live video over Micro HDMI (Type D), but does not list this model for its X Webcam software.

1. With the camera off, connect its Micro HDMI port to the HDMI input of a USB capture card. Plug the card into the computer, then turn on the camera in shooting mode (not playback).
2. Enable the camera in the booth, then choose the capture card in **Camera source**. Its name may be something like `USB Video`, not `Fujifilm`. If camera icons appear in the preview, try **Shooting Menu 5 → HDMI Output Info Display → Off**.
3. Check the preview on the computer you will use at the event. If the card appears but the preview is black, check the camera mode and HDMI connection; try a Full HD (1080p) movie setting instead of 4K. If no capture device appears, check whether the operating system recognizes it and close other apps that may be using it.

The booth captures frames from the live feed; it does **not** fire the Fujifilm shutter. For stills taken with the camera’s shutter, copy the JPEGs from the SD card and use **Import 3 photos**. If the camera is a different model, check its webcam support and ports before following the X-A5 steps.

References: [X-A5 HDMI instructions](https://fujifilm-dsc.com/en/manual/x-a5/connections/hdmi_output/index.html) · [X-A5 shooting settings](https://fujifilm-dsc.com/en/manual/x-a5/menu_shooting/shooting_memu5/index.html) · [Fujifilm X Webcam compatibility](https://www.fujifilm-x.com/global/support/compatibility/software/x-webcam/) · [Google Drive upload instructions](https://support.google.com/drive/answer/2424368)
