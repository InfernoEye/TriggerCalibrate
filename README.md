# Trigger Calibrate

A [Decky Loader](https://github.com/SteamDeckHomebrew/decky-loader) plugin for calibrating analog triggers from Game Mode.

It adjusts the range Linux reports for each trigger (evdev). It does **not** write to controller firmware, and it can’t repair a jumpy or broken sensor.

## Features

- Live percentage bars for the left and right triggers
- Guided calibration: let go, then pull and hold
- Reset to the original range
- Calibration is saved and reapplied while the plugin runs
- Compatibility report for controllers that aren’t detected

## Compatibility

| Device | OS | Status |
|---|---|---|
| ASUS ROG Ally Z1 Extreme | CachyOS Handheld | Tested |

Other controllers with standard Linux trigger input may work. Controllers that Steam reads directly over hidraw (including many PlayStation and Switch controllers) may not be affected.

## Install

1. Download `trigger-calibrate.zip` from Releases.
2. In Decky’s settings, turn on **Developer mode**.
3. Go to **Developer** → **Install Plugin from ZIP File** and pick the file.

## Usage

1. Squeeze each trigger. If it already goes from 0% to 100%, there’s nothing to calibrate.
2. Press **Calibrate left** or **Calibrate right** and follow the instructions.
3. Press **Restart InputPlumber** (controls drop for a few seconds).
4. Restart Steam and check the result in Steam’s controller test.

**Before uninstalling,** press **Reset to original**, then restart InputPlumber and Steam.

## Troubleshooting

If your triggers aren’t detected, press **Save compatibility report** and attach `trigger-report-*.txt` from your Downloads folder to a GitHub issue.

The report lists your device model, kernel, input devices and HID device names. Read it before sharing, as device names can contain personal information.

## Permissions

The plugin runs as **root**, which it needs to read and change input devices and to restart InputPlumber.

## Building from source

You need Git, Node.js, pnpm 9 and `zip`.

```bash
git clone https://github.com/InfernoEye/TriggerCalibrate.git
cd TriggerCalibrate
pnpm install
pnpm build
```

Then package it (If on linux):

```bash
mkdir -p "out/Trigger Calibrate"
cp -r dist main.py plugin.json package.json README.md LICENSE "out/Trigger Calibrate/"
cd out && rm -f ../trigger-calibrate.zip && zip -r ../trigger-calibrate.zip "Trigger Calibrate"
```

Then package it (If on windows):
```ps
New-Item -ItemType Directory -Force "out\Trigger Calibrate" | Out-Null
Copy-Item -Recurse -Force dist, main.py, plugin.json, package.json, README.md, LICENSE "out\Trigger Calibrate"
tar -a -c -f trigger-calibrate.zip -C out "Trigger Calibrate"
```

The installable file is `trigger-calibrate.zip` in the project folder.

## License

BSD-3-Clause. See [LICENSE](LICENSE).
