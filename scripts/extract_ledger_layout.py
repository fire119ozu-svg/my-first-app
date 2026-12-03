"""
防火対象物台帳の Excel(.xls)から枠の情報(列幅・行の高さ・結合・罫線・字体・固定の文字)を取り出し、
src/export/ledger/ledgerLayout.json を作る。台帳の様式が変わったときに使う。

原本の .xls はリポジトリに入れない(利用者から受け取ったもの)。

準備:
  pip install --target <作業用フォルダ>/pylib xlrd==2.0.1 openpyxl
  soffice --headless --convert-to xlsx 台帳.xls   # 余白の読み取り用

実行:
  PYTHONPATH=<作業用フォルダ>/pylib python3 scripts/extract_ledger_layout.py 台帳.xls 台帳.xlsx src/export/ledger/ledgerLayout.json

シートの順番は原本のとおり(0:台帳表(防災) 1:台帳表(防火) 2:台帳裏 3:棟別 表 4:棟別 裏
5〜8:新検査項目 9:テナント台帳)。台帳表は(防火)を使い、(防災)との違い(4か所の文字)は ledger.ts で書き換える。
棟別 裏は棟別 表と同じ枠なので取り出さない。
"""
import json
import sys

import openpyxl
import xlrd

SHEETS = [('omote', 1), ('ura', 2), ('tobetsu', 3), ('hourei1', 5), ('hourei2', 6), ('jourei1', 7), ('jourei2', 8), ('tenant', 9)]
H = {0: None, 1: 'left', 2: 'center', 3: 'right', 4: 'fill', 5: 'justify', 6: 'centerContinuous', 7: 'distributed'}
V = {0: 'top', 1: 'middle', 2: 'bottom', 3: 'justify', 4: 'distributed'}
LINE = {0: None, 1: 'thin', 2: 'medium', 3: 'dashed', 4: 'dotted', 5: 'thick', 6: 'double', 7: 'hair', 8: 'mediumDashed',
        9: 'dashDot', 10: 'mediumDashDot', 11: 'dashDotDot', 12: 'mediumDashDotDot', 13: 'slantDashDot'}


def main(src_xls, src_xlsx, out):
    book = xlrd.open_workbook(src_xls, formatting_info=True)
    ox = openpyxl.load_workbook(src_xlsx)
    styles, index = [], {}

    def add(s):
        key = json.dumps(s, sort_keys=True, ensure_ascii=False)
        if key not in index:
            index[key] = len(styles)
            styles.append(s)
        return index[key]

    def style_of(xfi, has_value):
        xf = book.xf_list[xfi]
        s = {}
        bd = xf.border
        border = {k: LINE[v] for k, v in (('t', bd.top_line_style), ('b', bd.bottom_line_style),
                                          ('l', bd.left_line_style), ('r', bd.right_line_style)) if LINE[v]}
        if border:
            s['b'] = border
        if xf.background.fill_pattern and xf.background.pattern_colour_index not in (64, 65):
            c = book.colour_map.get(xf.background.pattern_colour_index)
            if c:
                s['fill'] = '%02X%02X%02X' % c
        if has_value:
            f = book.font_list[xf.font_index]
            s['f'] = [f.name, f.height / 20] + ([1] if f.bold else [])
            if f.underline_type:
                s['u'] = 1
            a = xf.alignment
            al = {}
            if H[a.hor_align]:
                al['h'] = H[a.hor_align]
            if V[a.vert_align] != 'bottom':
                al['v'] = V[a.vert_align]
            if a.text_wrapped:
                al['w'] = 1
            if a.shrink_to_fit:
                al['s'] = 1
            if a.indent_level:
                al['i'] = a.indent_level
            if a.rotation:
                al['r'] = a.rotation
            if al:
                s['a'] = al
        return s

    sheets = {}
    for key, i in SHEETS:
        sh = book.sheet_by_index(i)
        ws = ox.worksheets[i]
        merges = [[r1 + 1, c1 + 1, r2, c2] for (r1, r2, c1, c2) in sh.merged_cells]
        raw = []
        for r in range(sh.nrows):
            for c in range(sh.ncols):
                v = sh.cell_value(r, c)
                s = style_of(sh.cell_xf_index(r, c), v != '')
                if v == '' and not s:
                    continue
                if isinstance(v, float) and v.is_integer():
                    v = int(v)
                raw.append((r + 1, c + 1, s, v))
        max_row = max([x[0] for x in raw] + [m[2] for m in merges])
        max_col = max([x[1] for x in raw] + [m[3] for m in merges])
        cells, runs = [], []
        for r, c, s, v in raw:
            st = add(s)
            if v != '':
                cells.append([r, c, st, v])
            elif runs and runs[-1][0] == r and runs[-1][2] + 1 == c and runs[-1][3] == st:
                runs[-1][2] = c
            else:
                runs.append([r, c, c, st])
        cols = []
        for c in range(max_col):
            info = sh.colinfo_map.get(c)
            cols.append(round(info.width / 256, 3) if info else 8.43)
        rows = {str(r + 1): round(info.height / 20, 2) for r, info in sh.rowinfo_map.items() if r + 1 <= max_row}
        pm = ws.page_margins
        # 文字ごとに字体の大きさが違うセル(○を16pt、狭い欄の縦書きを8ptなど) [行, 列, [[開始位置, 字体名, 大きさ, 太字], ...]]
        rich = []
        for (r, c), runlist in sorted(sh.rich_text_runlist_map.items()):
            parts = []
            for pos, fi in runlist:
                f = book.font_list[fi]
                parts.append([pos, f.name, f.height / 20] + ([1] if f.bold else []))
            rich.append([r + 1, c + 1, parts])
        sheets[key] = {
            'cols': cols, 'rows': rows, 'dr': ws.sheet_format.defaultRowHeight, 'merges': merges,
            'cells': cells, 'runs': runs, 'rich': rich,
            'margins': {k: round(getattr(pm, k), 3) for k in ('left', 'right', 'top', 'bottom', 'header', 'footer')},
        }
    with open(out, 'w', encoding='utf-8') as f:
        json.dump({'styles': styles, 'sheets': sheets}, f, ensure_ascii=False, separators=(',', ':'))


if __name__ == '__main__':
    main(*sys.argv[1:4])
