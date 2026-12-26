# Firmware: on, off, and when it doesn't start

The same steps as on the page's Firmware tab, which checks each one and makes the file. Written from `src/firmware/guide.ts` by a test:
don't edit it here.

Squarp's file: <https://squarp.net/legacy/pyramid/firmware/>. Not made, checked or supported by Squarp.

## Putting it on a Pyramid with its original firmware

**UNTESTED ON A UNIT**

### 1. Is this for you?

For a Squarp Pyramid that runs PyraOS 4.03, the last version Squarp made. Not for a Hapax, a Hermod or any other box.

We use it on an MK1. Squarp says that MK2 and MK3 have the same electronics; we haven't tried them.

To see the version, hold 2ND and press FX, then choose INFO. If it is older, first put Squarp's own 4.03 on in the way their page describes, and come back.

You need the Pyramid's SD card and, this first time, a card reader: Squarp's firmware can't take a file over USB. Later updates go over the USB lead. It takes about 10 minutes.

Your projects are on the card and stay as they are, and the Pyramid plays as before.

Every firmware update erases the saved SETTINGS, the saved track names and channels, and the tuning of the CV outputs, also one with Squarp's own file. That is how the part that takes the file works; we read it in its code. You set them again afterwards, so note them first: a later step says when.

Before you go on:

- [ ] INFO says 4.03
- [ ] I have its SD card and a card reader

### 2. What can go wrong

4.03-M6 runs on our own Pyramid, an MK1, but we didn't put it on with this page. The version before, 4.03-M4, we did, in just this way, and went back. What you do is at your own risk.

What is replaced is the Pyramid's own program, and with it the saved settings and the CV tuning go. It happens only when you switch on with the big encoder held down. The part that does this at power-on is not in the file and is never changed by it. So a program that doesn't start can always be replaced in the same way, with ours or with Squarp's.

Don't switch off or pull the lead or the card while it is updating. If it happens all the same: switch on again with the encoder held.

Nothing needs to be opened. This isn't made, checked or supported by Squarp, and they no longer give support for the Pyramid.

Before you go on:

- [ ] I understand, and do this at my own risk

### 3. Note your settings, and switch USB on

The Pyramid looks at its USB setting only when it is switched on. With USB off, this page can't reach it.

Every firmware update erases the saved SETTINGS, the saved track names and channels, and the tuning of the CV outputs, also one with Squarp's own file. That is how the part that takes the file works; we read it in its code. They can't be copied to a computer: take photos of the SETTINGS pages, and of the tracks' names and channels if they aren't in a project.

Do you use the CV outputs? Then they have to be tuned again afterwards, with a voltmeter, as the Pyramid's manual describes. If you can't do that, don't update.

1. Hold 2ND and press FX to open SETTINGS, choose MISC, and set USB to ON.
2. In SETTINGS > SAVE choose SAVE TRACKS, then SAVE SETTINGS. Without that the setting is lost at power-off. After the update USB was on by itself on our own Pyramid; if it isn't on yours, set it once more.
3. Take care not to choose RESET SETTINGS there: it doesn't ask, and it erases the tuning of the CV outputs.

Before you go on:

- [ ] I have noted my settings, and USB is ON

### 4. Copy your card first

Switch the Pyramid off, put its card in the computer and copy everything on it to a new folder, the BACKUP folder too. This is everything you made on it.

The update doesn't touch your projects. The copy is for a card that fails, and for the case that it has to be formatted.

Then make sure that the update can be read. The part of the Pyramid that takes PyraOs.bin at power-on reads right only in the first 4 GB of a card, whatever firmware is on. What counts is where on the card the file comes to lie, not how much there is: on a card that was fuller once, a small file can land far up. On a card of 4 GB or less it can't. A larger one: copy it, format it (FAT32), and put PyraOs.bin on it first, before the rest goes back.

Before you go on:

- [ ] The card is 4 GB or smaller, or it is freshly formatted and PyraOs.bin goes on it before anything else

One of these:

- [ ] I copied the whole card, and opened the copy to look
- [ ] There is nothing on the card that I want to keep

### 5. Get PyraOS 4.03 from Squarp

Download PyraOs.bin 4.03 from Squarp's page. Take 4.03: the older versions there have the same file name. It is one file and not a zip. Then choose it here.

We may not give you Squarp's firmware, so the page makes ours from your copy: it checks that the file is exactly 4.03, adds our changes and checks that the result is exactly ours. All of it happens in this tab. Nothing is uploaded.

On a Mac: It lands in Downloads. If you have downloaded it before, the new one is called PyraOs (1).bin or similar: here that does no harm.

On Windows: It lands in Downloads, maybe shown as PyraOs without .bin. If you have downloaded it before, the new one is called PyraOs (1).bin: here that does no harm.

### 6. Put the finished file on the card

Put the Pyramid's card in this computer, press Choose the card, and choose it. The page puts two files on it: PyraOs.bin, the finished one, and PyraOs-stock.bin, Squarp's own, which is your way back. It reads both back and says whether they are right. It deletes nothing: another PyraOs.bin that is there is kept as PyraOs-old.bin.

1. Choose the card itself and not a folder on it. The browser asks whether this page may change files there: allow it.
2. If you formatted the card, do this first. Then copy the rest back, but not the PyraOs.bin that is in your copy.
3. Eject the card, and put it in the Pyramid while that is switched off.

By hand, where the browser can't do it (Firefox, for one):

1. If there is a PyraOs.bin on the card, rename it to PyraOs-stock.bin.
2. Save the finished file straight to the card, as PyraOs.bin. On a card you have formatted it is the first thing that goes on.
3. If there is no PyraOs-stock.bin on the card, put a copy of Squarp's file there under that name. It is your way back. If you formatted the card, copy the rest back now, but not the PyraOs.bin that is in your copy.
4. It must be in the card itself, not in a folder, and be called exactly PyraOs.bin. PyraOs(1).bin, PyraOs.bin.bin or PyraOs.bin.txt are not found.
5. Let the page look: choose the file on the card here once more. A download of that name you had before makes the browser call the new one PyraOs (1).bin, and the wrong one is easily copied.
6. Eject the card, and put it in the Pyramid while that is switched off.

On a Mac: The card must be FAT32. In Disk Utility this is MS-DOS (FAT), with Master Boot Record as the scheme. To see the whole file name, click the file and press Command I. Formatting erases the card: copy it first.

On Windows: The card must be FAT32, not exFAT: right-click the card, Properties. To see whole file names, switch on File name extensions in the View menu. Formatting erases the card: copy it first.

Before you go on:

- [ ] The file is on the card, and the card is in the Pyramid

### 7. Switch on with the big encoder held down

At the end INFO must say PYRAM0D M6 and PYRAOS 4.03. Its zero has a line through it. The name is on the display at power-on too, but only for a moment.

1. Switch the Pyramid off.
2. Hold the big encoder down (menu encoder, in Squarp's words), and no other button, and switch on. FX held at power-on would erase the tuning of the CV outputs.
3. Keep holding until the display shows that something is happening, then let go. Don't switch off: wait until it runs as usual.
4. Then switch off and on once more, without the encoder. On our own Pyramid the computer didn't see it before that.
5. Look which firmware it has now: hold 2ND and press FX to open SETTINGS, and choose INFO.
6. Set your SETTINGS again from your photos, then SETTINGS > SAVE: SAVE TRACKS first, then SAVE SETTINGS. The update has erased them. If you use the CV outputs, tune them again.

### 8. Is it there?

Connect the Pyramid's USB socket to this computer, with a lead that carries data. Then let the page ask it which firmware it has. Use Chrome or Edge; no driver is needed.

### 9. First light

If something that sounds is connected, turn it down first.

1. Open the Panel tab. The Pyramid's own screen and lights are there.
2. Press LIVE there: the Pyramid changes to LIVE mode.
3. Press PLAY, watch the lights run, and press STOP.
4. Open the Card tab and save the whole card to this computer: from now on that goes without a card reader.

## Updating from 4.03-M3, M4 or M5, over USB

**UNTESTED ON A UNIT**

### 1. Is this for you?

For a Pyramid that already has our firmware, 4.03-M3, M4 or M5, and is connected to this page. This puts 4.03-M6 on.

What is new in it: the Pyramid catches SysEx dumps from other gear at MIDI IN or USB and saves them on its card, and sends such files again from its card. For you if you keep sounds or settings of other units as SysEx.

What it mends: a read error on a failing card can no longer spoil the files beside the one being saved. Next to 4.03-M3 also: SAVE and LOAD say so when the card fails, where the Pyramid used to hang, and projects on a card with more than 4 GB on it are safe.

Every firmware update erases the saved SETTINGS, the saved track names and channels, and the tuning of the CV outputs, also one with Squarp's own file. That is how the part that takes the file works; we read it in its code. Take photos of the SETTINGS pages before you begin, and of the tracks' names and channels if they aren't in a project.

Do you use the CV outputs? Then they have to be tuned again afterwards, with a voltmeter, as the Pyramid's manual describes. If you can't do that, don't update.

The page looks for itself whether there is room for the file in the first 4 GB of the card, and stops before anything is changed if there isn't: what takes the file at power-on couldn't read it there. Then it says what to do. If there are more than about 3 GB on the card, that is mostly this: format it, do the update with little on it, and copy the rest back afterwards.

No card reader is needed: the page puts the file on the card over USB. Reckon on a few minutes. You will need Squarp's PyraOs.bin 4.03 again, since the page can't keep a copy of it.

Before you go on:

- [ ] The Pyramid is stopped, and no SAVE/LOAD page is open
- [ ] The card is in, and it stays in until the page says so
- [ ] I have noted my settings

### 2. What can go wrong

Nobody has yet taken a Pyramid through these steps from this page. The same firmware files run on our own Pyramid. What you do is at your own risk.

What is replaced is the Pyramid's own program, and with it the saved settings and the CV tuning go. It happens only when you switch on with the big encoder held down. The part that does this at power-on is not in the file and is never changed by it. So a program that doesn't start can always be replaced in the same way, with ours or with Squarp's.

Don't switch off or pull the lead or the card while it is updating. If it happens all the same: switch on again with the encoder held.

Nothing needs to be opened. This isn't made, checked or supported by Squarp, and they no longer give support for the Pyramid.

Before you go on:

- [ ] I understand, and do this at my own risk

### 3. Copy your card first

Save the whole card to this computer: the Card tab does it over USB, or use a card reader.

The update doesn't touch your projects. The copy is for a card that fails, and for the case that it has to be formatted.

One of these:

- [ ] I copied the whole card, and opened the copy to look
- [ ] There is nothing on the card that I want to keep

### 4. Get PyraOS 4.03 from Squarp

Download PyraOs.bin 4.03 from Squarp's page. Take 4.03: the older versions there have the same file name. It is one file and not a zip. Then choose it here.

We may not give you Squarp's firmware, so the page makes ours from your copy: it checks that the file is exactly 4.03, adds our changes and checks that the result is exactly ours. All of it happens in this tab. Nothing is uploaded.

On a Mac: It lands in Downloads. If you have downloaded it before, the new one is called PyraOs (1).bin or similar: here that does no harm.

On Windows: It lands in Downloads, maybe shown as PyraOs without .bin. If you have downloaded it before, the new one is called PyraOs (1).bin: here that does no harm.

### 5. Put the file on the card over USB

The page writes the file under another name, reads it back whole, and only then gives it its real name. The file that was there is kept as PyraOs-old.bin. Before and after, it looks whether the file lies in the first 4 GB of the card, where it can be read at power-on. It takes some minutes.

Leave the panel alone and the card in while it runs. With 4.03-M3, pulling the card makes the Pyramid hang until it is switched off. Close its SAVE/LOAD page first.

You can stop at any time but the last few seconds. The Pyramid keeps running on what it has, and starting again goes on where it was.

### 6. Switch on with the big encoder held down

At the end INFO must say PYRAM0D M6 and PYRAOS 4.03. Its zero has a line through it. The name is on the display at power-on too, but only for a moment.

1. Switch the Pyramid off.
2. Hold the big encoder down (menu encoder, in Squarp's words), and no other button, and switch on. FX held at power-on would erase the tuning of the CV outputs.
3. Keep holding until the display shows that something is happening, then let go. Don't switch off: wait until it runs as usual.
4. Then switch off and on once more, without the encoder. On our own Pyramid the computer didn't see it before that.
5. Look which firmware it has now: hold 2ND and press FX to open SETTINGS, and choose INFO.
6. Set your SETTINGS again from your photos, then SETTINGS > SAVE: SAVE TRACKS first, then SAVE SETTINGS. The update has erased them. If you use the CV outputs, tune them again.

### 7. Is it there?

Connect the Pyramid's USB socket to this computer, with a lead that carries data. Then let the page ask it which firmware it has. Use Chrome or Edge; no driver is needed.

### 8. First light

If something that sounds is connected, turn it down first.

1. Open the Panel tab. The Pyramid's own screen and lights are there.
2. Press LIVE there: the Pyramid changes to LIVE mode.
3. Press PLAY, watch the lights run, and press STOP.
4. Open the Card tab and save the whole card to this computer: from now on that goes without a card reader.

## Going back to Squarp's firmware, with a card reader

### 1. Before you go back

We have taken our own Pyramid, an MK1, from our 4.03-M4 back to Squarp's firmware with this page. What you do is at your own risk.

Going back gives you Squarp's firmware exactly as it was. Projects saved with ours load as before. What goes is this page, which can no longer see or reach the Pyramid, and with it sending and catching SysEx.

Every firmware update erases the saved SETTINGS, the saved track names and channels, and the tuning of the CV outputs, also one with Squarp's own file. That is how the part that takes the file works; we read it in its code. Take photos of the SETTINGS pages first.

Do you use the CV outputs? Then they have to be tuned again afterwards, with a voltmeter, as the Pyramid's manual describes. If you can't do that, stay on the firmware you have.

One thing must be right first. Squarp's firmware loses its way past the first 4 GB of a card: what lies there it reads and writes in the wrong place, at the start of the card. Ours doesn't. If there is more than that on yours, or was once, move to a card laid out anew with less on it before you go back.

It puts each new thing further up than the last. So on a large card it can get there in time with little on it: with Squarp's firmware a card of 4 GB or less is the safe one.

Copy the card to the computer first. The Card tab does it over USB.

Then make sure that the update can be read. The part of the Pyramid that takes PyraOs.bin at power-on reads right only in the first 4 GB of a card, whatever firmware is on. What counts is where on the card the file comes to lie, not how much there is: on a card that was fuller once, a small file can land far up. On a card of 4 GB or less it can't. A larger one: copy it, format it (FAT32), and put PyraOs.bin on it first, before the rest goes back.

This way the page can't measure the card: it goes by what you say here.

On a Mac: With the card in the computer, click it in the Finder and press Command I: the line Used says how much is on it.

On Windows: With the card in the computer, right-click it in the File Explorer and choose Properties: the line Used space says how much is on it.

Before you go on:

- [ ] There is less than 4 GB on the card
- [ ] The card is 4 GB or smaller, or it is freshly formatted and PyraOs.bin goes on it before anything else
- [ ] I have a copy of everything on the card that I want to keep
- [ ] I have noted my settings
- [ ] I understand, and do this at my own risk

### 2. Get PyraOS 4.03 from Squarp

Download PyraOs.bin 4.03 from Squarp's page. Take 4.03: the older versions there have the same file name. It is one file and not a zip. Then choose it here: the page checks that it is exactly Squarp's 4.03. If you kept it on the card as PyraOs-stock.bin, choose that.

### 3. Put Squarp's file on the card

Put the Pyramid's card in this computer, press Choose the card, and choose it. The page puts the file you just chose on it as PyraOs.bin, reads it back and says whether it is right. It deletes nothing: another PyraOs.bin that is there is kept as PyraOs-pyram0d.bin.

1. Choose the card itself and not a folder on it. The browser asks whether this page may change files there: allow it.
2. If you formatted the card, do this first. Then copy the rest back, but not the PyraOs.bin that is in your copy.
3. Eject the card, and put it in the Pyramid while that is switched off.

By hand, where the browser can't do it (Firefox, for one):

1. If there is a PyraOs.bin on the card, rename it to PyraOs-pyram0d.bin, or delete it.
2. Save the checked file straight to the card, as PyraOs.bin. On a card you have formatted it is the first thing that goes on; copy the rest back after it, but not the PyraOs.bin that is in your copy.
3. It must be in the card itself, not in a folder, and be called exactly PyraOs.bin. PyraOs(1).bin, PyraOs.bin.bin or PyraOs.bin.txt are not found.
4. Let the page look: choose the file on the card here once more. A download of that name you had before makes the browser call the new one PyraOs (1).bin, and the wrong one is easily copied.
5. Eject the card, and put it in the Pyramid while that is switched off.

On a Mac: The card must be FAT32. In Disk Utility this is MS-DOS (FAT), with Master Boot Record as the scheme. To see the whole file name, click the file and press Command I. Formatting erases the card: copy it first.

On Windows: The card must be FAT32, not exFAT: right-click the card, Properties. To see whole file names, switch on File name extensions in the View menu. Formatting erases the card: copy it first.

Before you go on:

- [ ] The file is on the card, and the card is in the Pyramid

### 4. Switch on with the big encoder held down

At the end INFO must say 4.03, without PYRAM0D and without M3.

1. Switch the Pyramid off.
2. Hold the big encoder down (menu encoder, in Squarp's words), and no other button, and switch on. FX held at power-on would erase the tuning of the CV outputs.
3. Keep holding until the display shows that something is happening, then let go. Don't switch off: wait until it runs as usual.
4. Then switch off and on once more, without the encoder. On our own Pyramid the computer didn't see it before that.
5. Look which firmware it has now: hold 2ND and press FX to open SETTINGS, and choose INFO.
6. Set your SETTINGS again from your photos, then SETTINGS > SAVE: SAVE TRACKS first, then SAVE SETTINGS. The update has erased them. If you use the CV outputs, tune them again.

### 5. Is it gone?

If the Pyramid is connected, let the page ask it. Squarp's firmware doesn't answer this page, so no answer is the right one. Without a USB lead you can pass this by: what the display says is enough.

### 6. Back on Squarp's firmware

Load a project and play it. PyraOs.bin can stay on the card: it is used only when the encoder is held at power-on.

To put ours on again, start at the first step.

## Going back to Squarp's firmware, over USB

### 1. Before you go back

We have taken our own Pyramid, an MK1, from our 4.03-M4 back to Squarp's firmware with this page. What you do is at your own risk.

Going back gives you Squarp's firmware exactly as it was. Projects saved with ours load as before. What goes is this page, which can no longer see or reach the Pyramid, and with it sending and catching SysEx.

Every firmware update erases the saved SETTINGS, the saved track names and channels, and the tuning of the CV outputs, also one with Squarp's own file. That is how the part that takes the file works; we read it in its code. Take photos of the SETTINGS pages first.

Do you use the CV outputs? Then they have to be tuned again afterwards, with a voltmeter, as the Pyramid's manual describes. If you can't do that, stay on the firmware you have.

One thing must be right first. Squarp's firmware loses its way past the first 4 GB of a card: what lies there it reads and writes in the wrong place, at the start of the card. Ours doesn't. If there is more than that on yours, or was once, move to a card laid out anew with less on it before you go back.

It puts each new thing further up than the last. So on a large card it can get there in time with little on it: with Squarp's firmware a card of 4 GB or less is the safe one.

Copy the card to the computer first. The Card tab does it over USB.

Over USB the page measures the card itself before it changes anything: it stops when there are more than 3.5 GB on it, when anything at all lies past the first 4 GB, or when Squarp's file wouldn't lie in them, where it can be read at power-on. Then it says what to do. On a card of 16 GB the look takes a minute or two, on a larger one longer.

Before you go on:

- [ ] I have a copy of everything on the card that I want to keep
- [ ] I have noted my settings
- [ ] I understand, and do this at my own risk

### 2. Get PyraOS 4.03 from Squarp

Download PyraOs.bin 4.03 from Squarp's page. Take 4.03: the older versions there have the same file name. It is one file and not a zip. Then choose it here: the page checks that it is exactly Squarp's 4.03. If you kept it on the card as PyraOs-stock.bin, choose that.

### 3. Put the file on the card over USB

The page writes the file under another name, reads it back whole, and only then gives it its real name. The file that was there is kept as PyraOs-old.bin. Before and after, it looks whether the file lies in the first 4 GB of the card, where it can be read at power-on. It takes some minutes.

Leave the panel alone and the card in while it runs. With 4.03-M3, pulling the card makes the Pyramid hang until it is switched off. Close its SAVE/LOAD page first.

You can stop at any time but the last few seconds. The Pyramid keeps running on what it has, and starting again goes on where it was.

### 4. Switch on with the big encoder held down

At the end INFO must say 4.03, without PYRAM0D and without M3.

1. Switch the Pyramid off.
2. Hold the big encoder down (menu encoder, in Squarp's words), and no other button, and switch on. FX held at power-on would erase the tuning of the CV outputs.
3. Keep holding until the display shows that something is happening, then let go. Don't switch off: wait until it runs as usual.
4. Then switch off and on once more, without the encoder. On our own Pyramid the computer didn't see it before that.
5. Look which firmware it has now: hold 2ND and press FX to open SETTINGS, and choose INFO.
6. Set your SETTINGS again from your photos, then SETTINGS > SAVE: SAVE TRACKS first, then SAVE SETTINGS. The update has erased them. If you use the CV outputs, tune them again.

### 5. Is it gone?

If the Pyramid is connected, let the page ask it. Squarp's firmware doesn't answer this page, so no answer is the right one. Without a USB lead you can pass this by: what the display says is enough.

### 6. Back on Squarp's firmware

Load a project and play it. PyraOs.bin can stay on the card: it is used only when the encoder is held at power-on.

To put ours on again, start at the first step.

## It doesn't start any more

**UNTESTED ON A UNIT**

### 1. What do you see?

Nobody has yet taken a Pyramid through these steps from this page. The same firmware files run on our own Pyramid. What you do is at your own risk.

Find what your Pyramid does in the table below, and try what it says. If that doesn't help, these steps put Squarp's own firmware on. They work with a Pyramid that no longer starts, since the part that takes the file runs first and is never changed by an update.

Every firmware update erases the saved SETTINGS, the saved track names and channels, and the tuning of the CV outputs, also one with Squarp's own file. That is how the part that takes the file works; we read it in its code. So they are gone after these steps. Do you use the CV outputs? Then they have to be tuned again afterwards, with a voltmeter, as the Pyramid's manual describes.

You need its card, or any other one, and a card reader. The card must hold less than 4 GB: past that Squarp's firmware reads and writes in the wrong place, at the start of the card.

Then make sure that the update can be read. The part of the Pyramid that takes PyraOs.bin at power-on reads right only in the first 4 GB of a card, whatever firmware is on. What counts is where on the card the file comes to lie, not how much there is: on a card that was fuller once, a small file can land far up. On a card of 4 GB or less it can't. A larger one: copy it, format it (FAT32), and put PyraOs.bin on it first, before the rest goes back.

On a Mac: With the card in the computer, click it in the Finder and press Command I: the line Used says how much is on it.

On Windows: With the card in the computer, right-click it in the File Explorer and choose Properties: the line Used space says how much is on it.

Before you go on:

- [ ] There is less than 4 GB on the card
- [ ] The card is 4 GB or smaller, or it is freshly formatted and PyraOs.bin goes on it before anything else
- [ ] I have a copy of everything on the card that I want to keep
- [ ] I understand, and do this at my own risk

### 2. Get PyraOS 4.03 from Squarp

Download PyraOs.bin 4.03 from Squarp's page. Take 4.03: the older versions there have the same file name. It is one file and not a zip. Then choose it here: the page checks that it is exactly Squarp's 4.03. If you kept it on the card as PyraOs-stock.bin, choose that.

### 3. Put Squarp's file on the card

Put the Pyramid's card in this computer, press Choose the card, and choose it. The page puts the file you just chose on it as PyraOs.bin, reads it back and says whether it is right. It deletes nothing: another PyraOs.bin that is there is kept as PyraOs-pyram0d.bin.

1. Choose the card itself and not a folder on it. The browser asks whether this page may change files there: allow it.
2. If you formatted the card, do this first. Then copy the rest back, but not the PyraOs.bin that is in your copy.
3. Eject the card, and put it in the Pyramid while that is switched off.

By hand, where the browser can't do it (Firefox, for one):

1. If there is a PyraOs.bin on the card, rename it to PyraOs-pyram0d.bin, or delete it.
2. Save the checked file straight to the card, as PyraOs.bin. On a card you have formatted it is the first thing that goes on; copy the rest back after it, but not the PyraOs.bin that is in your copy.
3. It must be in the card itself, not in a folder, and be called exactly PyraOs.bin. PyraOs(1).bin, PyraOs.bin.bin or PyraOs.bin.txt are not found.
4. Let the page look: choose the file on the card here once more. A download of that name you had before makes the browser call the new one PyraOs (1).bin, and the wrong one is easily copied.
5. Eject the card, and put it in the Pyramid while that is switched off.

On a Mac: The card must be FAT32. In Disk Utility this is MS-DOS (FAT), with Master Boot Record as the scheme. To see the whole file name, click the file and press Command I. Formatting erases the card: copy it first.

On Windows: The card must be FAT32, not exFAT: right-click the card, Properties. To see whole file names, switch on File name extensions in the View menu. Formatting erases the card: copy it first.

Before you go on:

- [ ] The file is on the card, and the card is in the Pyramid

### 4. Switch on with the big encoder held down

At the end INFO must say 4.03, without PYRAM0D and without M3.

1. Switch the Pyramid off.
2. Hold the big encoder down (menu encoder, in Squarp's words), and no other button, and switch on. FX held at power-on would erase the tuning of the CV outputs.
3. Keep holding until the display shows that something is happening, then let go. Don't switch off: wait until it runs as usual.
4. Then switch off and on once more, without the encoder. On our own Pyramid the computer didn't see it before that.
5. Look which firmware it has now: hold 2ND and press FX to open SETTINGS, and choose INFO.
6. Set your SETTINGS again from your photos, then SETTINGS > SAVE: SAVE TRACKS first, then SAVE SETTINGS. The update has erased them. If you use the CV outputs, tune them again.

### 5. Is it gone?

If the Pyramid is connected, let the page ask it. Squarp's firmware doesn't answer this page, so no answer is the right one. Without a USB lead you can pass this by: what the display says is enough.

### 6. Back on Squarp's firmware

Load a project and play it. PyraOs.bin can stay on the card: it is used only when the encoder is held at power-on.

To put ours on again, start at the first step.

## Nothing happens

| ID | What you see | What to try, most likely first | Where we know it from |
|---|---|---|---|
| N1 | INFO says PYRAM0D M6, but the page doesn't see the Pyramid | 1. Switch it off and on once more, without the encoder.<br>2. Set SETTINGS > MISC > USB to ON, choose SAVE SETTINGS, and switch it off and on: it looks at that only at power-on.<br>3. Try another USB lead: some only charge.<br>4. Close other music programs: one of them may have the port. | seen on our own Pyramid |
| N2 | INFO still shows the old firmware: the update didn't start | 1. Switch off, hold the big encoder down first, then switch on, and keep holding.<br>2. Look at the file: exactly PyraOs.bin, in the card itself and not in a folder.<br>3. Look at the card: FAT32 and not exFAT.<br>4. Copy the card, format it (FAT32), and put only PyraOs.bin on it. Or try another card. | from Squarp's own instructions |
| N3 | The page says that nothing answers | 1. Look in SETTINGS > INFO (hold 2ND and press FX). Without PYRAM0D or M3 there, it is Squarp's firmware, which doesn't answer.<br>2. USB may have been OFF at power-on: set it to ON, choose SAVE SETTINGS, and switch off and on.<br>3. Use Chrome or Edge, and allow MIDI when it asks.<br>4. Try another lead, straight to the computer. | read from the firmware, never seen |
| N4 | The page doesn't take the file you chose | 1. Download 4.03 again from Squarp's page: every version there is called PyraOs.bin.<br>2. Choose the file as it was downloaded, not one that a program has opened and saved. | read from the firmware, never seen |
| N5 | It stops at READY TO JUMP, with a line that starts with JUMPING TO | 1. Copy the card to the computer, format it (FAT32), and put only PyraOs.bin on it. Then again with the encoder held.<br>2. Try another card. | an owner's report, not seen by us |
| N6 | It says that it finds no card or no PyraOs | 1. Push the card in until it clicks.<br>2. Look at the name: exactly PyraOs.bin, not in a folder.<br>3. Format the card as FAT32, or try another one. | read from the firmware, never seen |
| N7 | It says ERASE ERROR or FLASH ERROR | 1. Switch off, and on again with the encoder held.<br>2. Use the power supply and not a USB port for it.<br>3. Try Squarp's own file. | read from the firmware, never seen |
| N8 | The display stays dark, or it stays on its first picture | 1. Switch on with the encoder held, with Squarp's PyraOs.bin on a freshly formatted card.<br>2. Try another card and another power supply.<br>3. If the display stays dark with the encoder held too, the update isn't what is in the way: one owner had that, and no cause was found. It may need a repair. | an owner's report, not seen by us |
| N9 | Putting the file on over USB stopped half-way | 1. Start it again: it goes on from what is on the card. Until it says that it is done, don't switch on with the encoder held.<br>2. With a card reader: if PyraOs.bin is missing, rename PyraOs-old.bin to it. That is the file you had. | seen with the firmware running in an emulator |
| N10 | The Pyramid hangs after the card was pulled out | 1. Switch it off and on. Squarp's firmware and our 4.03-M3 wait for the card for ever; the later ones give up after a while and say so. | seen with the firmware running in an emulator |
| N11 | SAVE FAILED | 1. Don't press SAVE again. The second one would put the half-made project in the place of the good copy in BACKUP.<br>2. Use SAVE AS with a new name, or put in another card and save there.<br>3. Later, with a card reader: the last good copy is in the BACKUP folder. | seen with the firmware running in an emulator |
| N12 | LOAD FAILED | 1. What is in the Pyramid now is not the whole project: don't save it.<br>2. Load it again. If it fails again, copy the card to a computer and try another card.<br>3. It can take 20 seconds before it says so. If it never ends, switch it off: nothing on the card is changed. | seen with the firmware running in an emulator |
| N13 | The CV outputs are out of tune | 1. The firmware was updated, RESET SETTINGS was chosen, or FX was held at power-on. Each of them erases the tuning, with Squarp's firmware too. Tune them again as the Pyramid's manual describes. | read from the firmware, never seen |
| N14 | The settings are gone after an update | 1. Every update erases them, with Squarp's file too. Set them again, and choose SAVE TRACKS and then SAVE SETTINGS. | read from the firmware, never seen |

## What to know about the firmware

- After SAVE FAILED, don't press SAVE again: use SAVE AS with a new name, or another card. A second SAVE replaces the good copy in BACKUP with the half-made one. (seen with the firmware running in an emulator)
- After LOAD FAILED, load again and don't save: the project in the Pyramid is not whole. (seen with the firmware running in an emulator)
- LOAD can take 20 seconds to say that it failed. A bad spot in the middle of a track can keep it going for ever, as with Squarp's firmware: switch it off, the card is not changed. (seen with the firmware running in an emulator)
- SAVE doesn't notice that the card is full, as with Squarp's firmware. (read from the firmware, never seen)
- What takes an update at power-on reads right only in the first 4 GB of a card, with every firmware. Over USB the page sees to it; with a card reader, format a larger card first and put PyraOs.bin on it before anything else. (read from the firmware, never seen)
- Every firmware update erases the saved SETTINGS, the saved track names and the tuning of the CV outputs, with Squarp's file too. (read from the firmware, never seen)
- A dump that begins just after the end of another one, on the same WAITING page, can be saved as .BAD though it is whole. Press STOP, and pad 2 again. (read from the firmware, never seen)
- A project that is loaded at power-on (AUTOLOAD) and comes in damaged is not reported. (read from the firmware, never seen)
