# Privacy policy: the Reelhouse apps for Android and Fire TV

Last updated: 23 December 2026

Reelhouse is software you run yourself. The Reelhouse app for Android connects only to the Reelhouse server you pair
it with or sign in to: your own, or one whose owner gave you an account. The people who make Reelhouse run no servers
for the app and receive no data from it. A pairing link opens a page on Reelhouse's website on the way, which never
sees the code in it (see **Pairing links** below).

This policy covers the app wherever you get it: from GitHub, from your Reelhouse server, from Google Play, or from the
Amazon Appstore for Fire TV and Fire tablets. It also covers the separate Reelhouse app for the Fire TV sticks that
run Amazon's Vega OS instead of Android (see **The app for Vega OS** below). Where they differ, it says so. The stores
have their own privacy policies for what they record when you install or update an app.

## What the app sends, and where

Only to the Reelhouse server you connect it to:

- your username and password when you sign in (the server answers with a sign-in token, which the app keeps instead);
- the device's name, so you can recognise it in the server's list of signed-in devices;
- what you play and how far you got, watched marks, what you search for, films and TV shows you ask the server's admin
  to add (Requests), downloads you start, and recordings you schedule;
- a picture for your account, if you choose one;
- if you use the app as a remote for your other devices, what you ask them to do (play this, pause, skip, stop, change
  the sound, subtitles or volume), which the server passes on to them; on a TV box, or a tablet you let your phone
  control, the server is told the app is open, whether the device is a Fire TV or a tablet (for its icon in the list
  of devices), and what it offers your phone (its sound tracks, subtitles and volume), so your phone can find and
  control it.
  A device you share with anyone at home is shown, with what's playing on it (to each of them only what their own
  account may see), to the others with an account on that server when they're on the same network;
- for the app tunnel, when you pair at home, the public half of a key made on the phone (the private half never leaves
  it). Paired away from home, the tunnel uses a key your server put in the pairing code.

And only when you sign in with a pairing code typed in, with your username and password, or with your phone on a TV:
the app first asks the network it's on where Reelhouse is, so that you needn't type its address. That's a short
message any device on that network can see, carrying nothing about you.

And only when a TV signs in with your phone (**Sign in with your phone** on the TV, **Settings → Sign in a TV** on
the phone): the TV sends the server that answered its name, with the public half of a key for the app tunnel made on
the TV. The server shows that name with a short code to the people signed in to it from the same network, until one of
them approves it or the code runs out after 10 minutes. Approving it on the phone signs that TV in to your account.

And only when you pair a TV from the phone away from home (**Settings → Sign in a TV → Away from home? Scan the TV's
QR code**): a pairing code for your account, sent straight to that TV over the Wi-Fi you share, encrypted with a key
that only the TV's screen shows.

What that server keeps is up to whoever runs it. Reelhouse's server keeps your watch history and resume points, and a
log of what was played on which device, which its admins can see. The others with an account on that server see the
films and shows you've watched lately in Watched by Others on their Home, with your name and picture, unless you
switch that off (Your account → Show what I watch to others).

## What stays on your device

The server's address, your sign-in token, your settings, what you chose for a film (its sound track, and any sound or
subtitle delay), the tunnel's keys and the videos you download, on the phone, tablet or TV the app is on. They stay
until you sign out, delete them, or uninstall the app.

## Camera

Only to scan the pairing QR code your Reelhouse server shows, or a TV's QR code (Sign in a TV, away from home). The
picture is read on the phone and is not saved or sent anywhere. You can pair without the camera by typing the code
instead.

## Your age (the app from Google Play only)

Some places' laws make Google Play tell apps their users' age range (California and Brazil from January 2027, and
Texas). There, the app from Google Play asks Google Play for yours when it starts, through Google Play's Age Signals
API. It uses the answer only to show a notice: that Reelhouse is meant for adults, if you're under 18, or that Google
Play needs you to confirm your age. It keeps the answer nowhere and sends it nowhere, not to your Reelhouse server
either. Anywhere else it doesn't ask. The app from GitHub, from your Reelhouse server or from the Amazon Appstore
never asks.

## Pairing links

Someone who runs Reelhouse can send you a pairing link by email or a message. It opens a page on Reelhouse's website
(reelhouseapp.com) that hands the link to the app. The pairing code and the tunnel's keys are in the part of the link
after the `#`, which your browser keeps to itself and never sends to the website. The website gets only the request
for the page, as for any web page, and keeps no log of it.

## Notifications

Only to show how downloads are going.

## The app for Vega OS

Newer Fire TV sticks, such as the Fire TV Stick 4K Select, run Amazon's Vega OS, which can't run Android apps, so
Reelhouse has a separate app for them on the Amazon Appstore. It connects only to your Reelhouse server too, and sends
and keeps the same things as above, with less: it has no camera, downloads, notifications or age check, doesn't upload
an account picture, and can't sign in a TV or control your other devices. It signs in with your phone as above (or a
code or password typed in), and has the app tunnel: signed in at home, it sends your server the public half of a key
made on the stick, and keeps the private half on the stick. Away from home it shows a QR code for your phone to scan
and listens on the Wi-Fi it's on until your phone sends it a pairing, as above (for 10 minutes at most); it then pairs
through the tunnel with the key your server made for that pairing, and keeps it on the stick. Your phone can control
it, as it can any Fire TV, and the server is told what it offers your phone, as above. Vega OS's own video player
plays the videos on the stick. Signing out in its **Settings**, or uninstalling it, removes what it stored, the
tunnel's keys included.

## Nothing else

No ads, no analytics, no crash reporting, and no third-party services in the app, apart from Google Play itself for
the age check above in the app from Google Play. The app from the Amazon Appstore uses no Amazon services: the
Appstore installs and updates it, and that's all. No data is sold or shared. Film details and artwork come through
your Reelhouse server (which may fetch them from TMDB), not from the app directly.

## Deleting your account and data

Your Reelhouse account, and everything kept with it (watch history, resume points, your picture, the devices you
signed in on), is on the Reelhouse server you use. The makers of Reelhouse hold no account or data of yours, so
there is nothing to delete with us. To delete it:

1. **If someone else runs your Reelhouse server,** ask them to delete your account. They do it in Reelhouse's web app
   under **Settings → Users**, with the delete button next to your name. That removes your account, its watch
   history and picture, and signs out your devices.
2. **If you run the server yourself,** delete accounts the same way. To remove everything, stop Reelhouse and delete
   its data folder (`/config` in Docker).
3. **On your phone, tablet or TV,** open the app's **Settings** and choose **Sign out**, which removes the sign-in and
   the tunnel's keys. Delete downloaded videos under **Downloads**, or uninstall the app, which removes everything it
   stored.

## Changes and questions

Changes to this policy are made in this file, with the date above. For questions, open an issue at
<https://github.com/grimreaper-byte/reelhouse/issues>.
