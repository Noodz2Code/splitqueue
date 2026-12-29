# Turns an iPhone HEIC photo into a JPEG: heic.py <photo> <out.jpg> <longest side, or 0 for full size>
# Uses the desktop's own image loader for the decoding, which also applies the photo's rotation.
import base64
import io
import sys

import gi
gi.require_version('GdkPixbuf', '2.0')
from gi.repository import GdkPixbuf
from PIL import Image, ImageCms

source, out, longest = sys.argv[1], sys.argv[2], int(sys.argv[3])
photo = GdkPixbuf.Pixbuf.new_from_file(source)
mode = 'RGBA' if photo.get_has_alpha() else 'RGB'
width, height, stride = photo.get_width(), photo.get_height(), photo.get_rowstride()
image = Image.frombytes(mode, (width, height), photo.get_pixels().ljust(stride * height, b'\0'), 'raw', mode, stride)
if mode == 'RGBA':
    white = Image.new('RGB', image.size, 'white')
    white.paste(image, mask=image.getchannel('A'))
    image = white
if longest:
    image.thumbnail((longest, longest))
# iPhones save in Display P3. Without converting, colours look dull once the profile is dropped later on.
profile = photo.get_option('icc-profile')
if profile:
    try:
        image = ImageCms.profileToProfile(image, ImageCms.ImageCmsProfile(io.BytesIO(base64.b64decode(profile))), ImageCms.createProfile('sRGB'))
    except ImageCms.PyCMSError:
        pass  # an unreadable profile still leaves a usable photo
image.info.clear()
image.save(out, 'JPEG', quality=93, subsampling=0)
