THIS COPY STARTS WITH THE TOUCH CONTROLS (joystick and buttons; Settings > Controls switches them).

SKYFIRE - Riders of the Cloud Sea
=================================

HOW TO PLAY
1. Unzip this archive anywhere (Desktop is fine). Keep the "game" folder next to the launch files.
2. Open the launch file for your computer:
     Windows : double-click  "Install Skyfire (Windows).bat"  to install it (Start menu + desktop
               shortcuts, uninstall in Settings > Apps; no administrator rights needed),
               or double-click  "Play Skyfire (Windows).bat"  to play without installing.
               "Play Skyfire - Touch screen (Windows).bat" starts with the touch controls.
     macOS   : double-click  "Play Skyfire (Mac).command"
               ("Play Skyfire - Touch screen (Mac).command" starts with the touch controls, full screen)
     Linux   : run           ./play-skyfire-linux.sh
3. On Windows the game opens in its own window (Microsoft Edge, which comes with Windows 10 and 11,
   or Google Chrome); closing that window ends the game. On macOS and Linux it opens in your browser:
   keep the small server window open while you play and close it when you are done.

The game runs in the browser because it is a WebGL 2 game. Google Chrome or Microsoft Edge give the
best results; recent Safari and Firefox also work. Nothing is installed and no internet connection is needed.
Settings and records are saved by the browser for http://localhost:8187 (or 127.0.0.1:8187); on Windows
they live in %LOCALAPPDATA%\Skyfire (the uninstaller asks whether to delete them).

IF THE COMPUTER BLOCKS THE LAUNCH FILE
- Windows "Windows protected your PC": click "More info", then "Run anyway".
- macOS "cannot be opened" / "Apple could not verify": open System Settings > Privacy & Security,
  scroll down and click "Open Anyway" next to "Play Skyfire (Mac).command"
  (on older macOS: right-click the file > Open > Open).

PLAY WITHOUT THE LAUNCH FILES
Any small web server pointed at the "game" folder works, for example in a terminal:
     cd game
     python3 serve.py        (or: node serve.mjs)
then open http://127.0.0.1:8187/ in the browser.
Opening game/index.html directly (file://) does not work: browsers block the game's modules there.

LANGUAGE
This copy of the game is in English only.

CONTROLS (keyboard and mouse) - press H or open Controls on the title screen for the same list
     Click the game view to capture the mouse; Esc pauses and frees it.
     Mouse               aim - Sora looks where you look
     W (hold)            fly forward; let go to flare and hover
     A / D               strafe in a hover, bank and turn in flight
     Space               climb; in flight: power wingbeat
     Ctrl                descend; in flight: tuck and dive
     S                   drift back; in flight: flare and slow down
     Shift               boost while flying forward
     Q / E               dodge hop left / right
     A or D, then Space  180-degree wingover (flying)
     S, then Space       Immelmann loop (flying)
     W W (double tap)    dash
     Left mouse (hold)   fire breath
     F                   fireball on release, hold to charge
     R                   INFERNO super breath (full meter)
     Tab                 cycle target lock
     Right mouse / Alt   circle the camera around Sora
     Mouse wheel         camera distance
     V                   chase / rider camera
     P                   photo mode
     H / M / Esc         controls / mute / pause

