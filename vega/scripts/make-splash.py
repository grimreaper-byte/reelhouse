"""Makes assets/raw/SplashScreenImages.zip, the splash Vega shows from the moment the app is launched until its first
frame: the boot screen's first moment (the reel alone, where src/ui/BootScreen.tsx draws it) on the app's background,
so the launch runs on into the boot screen without a jump. Run from vega/: python scripts/make-splash.py

Amazon's format (React Native for Vega 0.83, SplashScreenManager): 1920x1080 PNGs named loop00000.png in a folder
_loop, and desc.txt ("width height fps", then "c 0 0 _loop" = keep showing it), zipped with no outer folder.
The reel's place was measured on the Fire TV Stick 4K Select (13 December 2026): 408x304 at (756, 320), as Vega
draws the layout at twice its size on a 1080p screen.
"""
import io
import zipfile

from PIL import Image

BACKGROUND = (0x11, 0x13, 0x15)  # Palette.background
REEL_AT = (756, 320)

frame = Image.new('RGB', (1920, 1080), BACKGROUND)
logo = Image.open('src/assets/logo.png').convert('RGBA')
assert logo.size == (408, 304), logo.size
frame.paste(logo, REEL_AT, logo)
png = io.BytesIO()
frame.save(png, 'PNG', optimize=True)

with zipfile.ZipFile('assets/raw/SplashScreenImages.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('_loop/', '')
    z.writestr('_loop/loop00000.png', png.getvalue())
    z.writestr('desc.txt', '1920 1080 1\nc 0 0 _loop\n')
print(f'assets/raw/SplashScreenImages.zip: one {frame.size[0]}x{frame.size[1]} frame, {len(png.getvalue())} bytes')
