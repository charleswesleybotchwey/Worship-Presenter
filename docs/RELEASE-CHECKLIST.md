# Release checklist: real screens, real hardware

The automatic tests run in a browser without screens, projectors, cameras or NDI.
Before telling churches about a new version, install it on the church PC and run this
list once (about 20 minutes). Tick each line; write down anything that fails, with the
version number, and send it in.

Version tested: ________  Date: ________  PC: ________  Tested by: ________

## 1. Install and update
- [ ] The previous version is installed and opens.
- [ ] Help → Check for updates finds the new version, installs it and restarts.
- [ ] After the restart, Help → About shows the new version number.
- [ ] Songs, services, themes, media and settings are all still there.

## 2. Screens
- [ ] With the projector (or TV) connected, the main output opens on it, full screen,
      and the app stays on the operator's monitor.
- [ ] A song goes live: the words appear on the projector straight away, with no
      "Sending…" or warning in Live.
- [ ] Next slide, next verse, next scripture: each changes on the projector at once.
- [ ] Blank, Logo, Clear: each does what it says on the projector.
- [ ] **Screens off, then back on**: the projector goes dark, Live says the screens are
      switched off; on again, the projector shows what is live now and Live shows no
      warning.
- [ ] Unplug the projector's cable for 10 seconds and plug it back: the picture comes
      back by itself (or the app says clearly what to do).
- [ ] With the app and an output on the same monitor, the app can be brought in front
      of the output.
- [ ] Stage screen / foldback (if used): shows the current and next slide and the clock.

## 3. Screen canvas
- [ ] Settings → Screens and outputs → the screen's canvas button → a layout with the words, a picture and a clock → Save and
      use on this screen: the projector shows all three in their places.
- [ ] A camera in a canvas view shows the live camera.
- [ ] On an LED wall or wide screen: the canvas fills the whole width, nothing stretched.
- [ ] Blank empties every view; Live again brings them back.

- [ ] Themes: add one from the gallery with "Add and use for all"; a song, its chorus, a reading and an announcement show it on the real screen, and the background moves smoothly.
- [ ] Themes: the same theme over NDI shows its background (still) and the same letters.
- [ ] First start after the update: everything is still there (songs, media, themes, services), and
      Settings > Import, backups and sync shows the folder in Public Documents. Make a manual
      backup on a USB stick before updating.
- [ ] Close the app, copy a profile's folder to another computer, and add it there under Profiles.
- [ ] Import an EasyWorship schedule with songs that are not in the library: only the item sent is marked Live.
- [ ] Virtual camera: set it up (Windows asks once), turn it on, choose it in Zoom, Teams and Google Meet; words change there with the screens. Then close and open the app while the call runs.
- [ ] Titles: a name comes in, changes and leaves on the lower third over NDI in OBS or vMix (moves smoothly, clean edges), and
      on a 4:3 projector it sits at the bottom.
- [ ] Titles: a design from the gallery with a photo for one speaker and none for another; a running line for five minutes over NDI (even, no stutter).
- [ ] Titles: a scoreboard from the phone (+ and -), and a five-minute countdown that leaves by itself at 0:00.
- [ ] Squeeze back over a song, a playing video and a camera: moves smoothly on the projector and over NDI,
      the video does not restart, and it goes back cleanly.

- [ ] The offering's QR code scans from the back of the room and opens the right page.
- [ ] With a camera on Main, the watched monitor shows it and the projector keeps its picture.

## 4. NDI and the livestream
- [ ] Tools → Stream monitor → Test NDI: every line is green, or says what to do.
- [ ] A screen set to NDI Stream appears in OBS / vMix under the screen's own name.
- [ ] Change its format, look and name and press Save each time: it restarts by itself, with no
      message about the name. After a rename, OBS lists the new name.
- [ ] A full screen with the alpha channel on is see-through around the words in OBS; a picture stays solid.
- [ ] With an NDI screen in OBS, end one "WebView2" process in Task Manager: the picture is back by
      itself within a minute, and OBS never loses the source.
- [ ] Words, pictures and a playing video come through, moving smoothly.
- [ ] A lower-third NDI output is see-through in OBS/vMix (only the words and band show);
      on Blank and Logo the band goes too.
- [ ] An NDI output with a screen canvas shows all its views.
- [ ] Computer sound over NDI (if used) is heard in OBS/vMix.
- [ ] Settings → Log: no "window capture failed" lines. If there are, the built-in
      renderer took over: note it (cameras and moving video need window capture).

## 5. Cameras and inputs
- [ ] Tools → Cameras: every camera and capture card shows live in the row; Cut is at once, Fade is smooth, no black between.
- [ ] Two or three cameras for ten minutes with the projector and NDI on: note the processor use and any stutter.
- [ ] A camera layout beside the words; the logo sweep on the projector, and with Shift+F5.
- [ ] Lower third with a camera over NDI: solid picture, words over it; Blank takes only the words off.
- [ ] Pull a camera's cable and put it back: it returns by itself.
- [ ] An NDI source (Find NDI sources) shows in a canvas view.
- [ ] Replay: keep one camera, wait 20 seconds, press Replay: the last seconds, slowly, on the
      projector and over NDI, then the camera again. Note the processor use with it on.
- [ ] Tools → Sound: a microphone is heard from the speakers, is on the recording and in OBS over
      NDI, and is silent at once when muted.
- [ ] A web page with a video: on the projector, the lower third, NDI and the stage at the same
      time, heard once. Close Main while it is live: the others keep it.

- [ ] Squeeze: a design with your number and QR code on the projector (scan the code from the
      back row), then "Sermon points". The movement is smooth on the church's computer.

## 6. Songs, Bible and media
- [ ] Search finds a song by number ("MHB 12"), by first line and by words in Twi/Fante.
- [ ] A two-language song: the Live language switch changes the screens; the Preview
      switch changes only that song.
- [ ] A song with three or more languages: the chosen languages carry on to the next song
      with the same languages.
- [ ] Bible: tick two translations, both show together; clicking a row only changes the
      translation.
- [ ] A video plays on the projector with sound from the right speaker.
- [ ] Backgrounds: a picture chosen under the library changes only the background.

## 7. Speech and remote
- [ ] Speech recognition (Deepgram and the offline model) picks up a Bible reference
      read aloud.
- [ ] The phone remote connects on the church Wi-Fi without starting it by hand, and
      next / previous / blank work.

- [ ] The second desk (the `/desk` address) on another computer: find a song and a passage, go
      live, change camera, bring in a title. Unplug its network and put it back.

## 8. Files
- [ ] Import an EasyWorship schedule: songs appear in the service, but are not added to
      the library unless chosen.
- [ ] Export a Worship Presenter package: "What goes in" lists only what is in the
      library now; open it on another PC and everything comes in, themes with their
      scripture layouts.

## 9. A real service
- [ ] No menu bar on the service window; the app's icon opens the menu. The top bar is one row
      on the church's own monitor.
- [ ] Change a song's words, look at the Service tab, come back: the words are still there. Close
      the window: it asks first.
- [ ] A web page with a video is live: "Mute everything" in Sound makes it silent, and back.
- [ ] Theme editor, Scripture, both languages in one box: drag and resize the box, save, and a
      reading on the screens sits in the same place.
- [ ] Drag every gap between the cards, close the app and open it: the sizes are kept. Double-click a
      gap: it goes back.
- [ ] Restart the computer, then open the app with NDI and the projector on: the app appears once,
      complete, then the projector, with no white flash on any screen.
- [ ] Take an item out of the service order and press Undo.
- [ ] Run a full practice service (Rehearsal off) from start to end without restarting
      the app. Note anything slow, confusing or wrong.

Signed off: ________

## One copy, and the check (30 Dec 2026)

- [ ] Start the app twice: the second start brings up the open window (also when it is minimised), and Task Manager shows one Worship Presenter window.
- [ ] Close the app and start it again at once: it opens.
- [ ] Install an update from inside the app, and move the data folder: the app comes back by itself both times.
- [ ] Put a video Windows cannot play (HEVC from a phone) and a wrong web address in the service order, press the tick at the top of the service order: both are listed and marked.

## Titles over a web page (30 Dec 2026)

- [ ] With a web page live on the projector, show an alert, a title, the timer and a prop: each lies over the page, the page stays visible round it, and the page is as before when they go.
- [ ] While they come and go, the service window keeps the keyboard (type in the song search meanwhile), and nothing flashes.
- [ ] Blank, Logo and the next song close the page and what was over it.

## The screens' shapes (30 Dec 2026)

- [ ] With a projector and a TV of different shapes connected, each small picture under Live has its own screen's shape and the same line breaks.
- [ ] A long verse on the stage screen: all its lines are seen.

## Titles card (30 Dec 2026)

- [ ] With Songs open, one click on a name in the card brings it on the stream, and the same click takes it off.
- [ ] On a 1366×768 laptop: the strip at the right edge opens the card, and the song list can still be read beside it.

## Go live and Clear (30 Dec 2026)

- [ ] Go live off: the projector shows the desktop, a song sent with F5 stays in the app. Go live on: that song is on the projector.
- [ ] Clear on the projector, on NDI and on the lower third: words, bands and pictures of the theme play out; the background stays.

## Auto-complete and the Titles card (30 Dec 2026)

- [ ] In Scriptures type `yoh`: the rest fills in; Tab, then `3:16`, opens the verse. `jn3:16` works too.
- [ ] In the box at the top type part of a song title: the song is in the list, Enter puts it in Preview.
- [ ] The library has no Titles tab. In the Titles card the settings button has the time it stays and Delete.

## Places are kept (31 Dec 2026)

- [ ] Type `John 3:16` in Scriptures: verse 16 is in view. Open Settings and come back: it still is.
- [ ] Titles card: turn on Main and Lower third, click a name: it is on the projector and on the stream.

## Theme editor (31 Dec 2026)

- [ ] On the church's slowest computer: a theme with a picture background; pull a size slider and drag a layer: it follows at once.
- [ ] Open the font list: it opens at once and scrolls.
- [ ] Change something on Songs, go to Scripture, change something there, Save: both are kept.

## Logo sweep (31 Dec 2026)

- [ ] Right-click the striped button beside Send: Settings opens at Logo sweep. Change a colour, Try it, then Shift+F5 in the service: the new colour crosses the screen.
- [ ] In Scriptures shift-click three verses and drag them to the service order: one item, and Preview has all three.

## Without a restart (31 Dec 2026, evening)

- [ ] Lower third theme, Scripture side: move the reference, Save. A verse on the stream has it there at once.
- [ ] New theme, Close: it is in the Themes list at once. Add a picture in Media: it is in Backgrounds at once.
