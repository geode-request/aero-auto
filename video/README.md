# Intro video

Source for the demo video on the home page (`frontend/public/intro.mp4` and `intro-poster.jpg`),
made with [Remotion](https://www.remotion.dev). Not part of the npm workspaces, so it is only
installed when you want to change the video.

```bash
cd video
npm install
npm run studio   # live preview and editing in the browser
npm run render   # writes ../frontend/public/intro.mp4 and the poster
```

All scenes are in `src/Intro.tsx` (1600x1000, 30 fps, 32 s). Timings are frame numbers.

If rendering fails with "Failed to launch the browser" on Windows (long folder paths), point it at
your installed Chrome: add `--browser-executable "C:/Program Files/Google/Chrome/Application/chrome.exe"`
to the render commands.
