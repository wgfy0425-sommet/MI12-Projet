import sys
from docx import Document
from docx.table import Table
from docx.text.paragraph import Paragraph

path = sys.argv[1]
out = sys.argv[2]

doc = Document(path)


def iter_block_items(parent):
    body = parent.element.body
    for child in body.iterchildren():
        if child.tag.endswith('}p'):
            yield Paragraph(child, parent)
        elif child.tag.endswith('}tbl'):
            yield Table(child, parent)


lines = []
for block in iter_block_items(doc):
    if isinstance(block, Paragraph):
        text = block.text.strip()
        if text:
            lines.append(f"[{block.style.name}] {text}")
    else:
        lines.append("[TABLE]")
        for row in block.rows:
            cells = []
            for c in row.cells:
                cells.append(" ".join(c.text.split()))
            lines.append("  | " + " | ".join(cells))
        lines.append("[/TABLE]")

with open(out, 'w', encoding='utf-8') as f:
    f.write("\n".join(lines))

print(f"paragraphes={sum(1 for l in lines if l.startswith('[') and not l.startswith('[TABLE') and not l.startswith('[/TABLE'))} lignes={len(lines)}")
