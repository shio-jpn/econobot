"""アプリに出てくる字だけを残した書体を作る。check.js が「字が足りない」と言ったら実行する。
  pip install fonttools brotli
  元の書体(SIL OFL): github.com/google/fonts の ofl/zenkakugothicnew・ofl/zenoldmincho・ofl/barlowsemicondensed
  python3 boki/tools/fonts.py 元の書体を置いたフォルダー && node boki/tools/stamp.js
"""
import glob, os, sys
from fontTools import subset
from fontTools.ttLib import TTFont

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
files = [os.path.join(root, 'index.html')] + sorted(glob.glob(root + '/data/*.js') + glob.glob(root + '/js/*.js'))
chars = sorted({c for f in files for c in open(f, encoding='utf8').read() if ord(c) >= 32})
for src, out in (('ZenKakuGothicNew-Medium', 'text'), ('ZenKakuGothicNew-Bold', 'bold'), ('ZenOldMincho-SemiBold', 'mincho'), ('BarlowSemiCondensed-Medium', 'num'), ('BarlowSemiCondensed-SemiBold', 'numb')):   # 数字は幅のそろった Barlow
    f = TTFont(glob.glob(os.path.join(sys.argv[1], '*' + src + '.ttf'))[0])
    lack = [c for c in chars if ord(c) not in f.getBestCmap()]
    o = subset.Options(); o.flavor = 'woff2'; o.layout_features = ['kern', 'tnum', 'lnum', 'palt', 'ccmp', 'locl', 'mark', 'vert', 'vrt2']   # vert = 縦書きの句読点
    s = subset.Subsetter(o); s.populate(text='0123456789.,%/' if out.startswith('num') else ''.join(chars)); s.subset(f)
    p = os.path.join(root, 'fonts', out + '.woff2'); subset.save_font(f, p, o)
    print(out, len(chars), '字', os.path.getsize(p) // 1024, 'KB 元の書体にない字:', ''.join(lack) if 'num' not in out else '-')
open(os.path.join(root, 'fonts', 'chars.txt'), 'w', encoding='utf8').write(''.join(chars))
