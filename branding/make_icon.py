# Demolition Crew's icon: a tower block folding down into a cloud of dust, a red charge with
# a lit fuse in front, on a hazard-yellow ground with black stripes at the foot.
import cairosvg

BG = "#FFC629"

def art(scale=1.0, mono=False, back=True):
    s = scale
    X = lambda v: 512 + (v - 512) * s
    p = []
    ink = "#ffffff" if mono else "#23272E"
    if back and not mono:
        p.append('<rect width="1024" height="1024" fill="#FFC629"/>')
        # hazard band along the bottom
        p.append('<clipPath id="c"><rect x="0" y="860" width="1024" height="164"/></clipPath><g clip-path="url(#c)">')
        p.append('<rect x="0" y="860" width="1024" height="164" fill="#23272E"/>')
        for i in range(-2, 14):
            x = i * 110
            p.append(f'<path d="M{x} 1024 L{x + 55} 1024 L{x + 220} 860 L{x + 165} 860 Z" fill="#FFC629"/>')
        p.append('</g>')
    # dust cloud
    if not mono:
        for cx, cy, r in [(300, 760, 150), (470, 720, 170), (660, 760, 150), (780, 800, 110), (210, 820, 110)]:
            p.append(f'<circle cx="{X(cx)}" cy="{X(cy)}" r="{r * s}" fill="#F3E7CC"/>')
    # the block, leaning, floors breaking
    g = f'<g transform="rotate(-11 {X(512)} {X(760)})">'
    floors = 5
    for k in range(floors):
        y = 700 - k * 110
        off = (k % 2) * 14 - 7
        g += f'<rect x="{X(360 + off)}" y="{X(y - 96)}" width="{300 * s}" height="{96 * s}" rx="{8 * s}" fill="{"#fff" if mono else "#8E9AA6"}"/>'
        if not mono:
            g += f'<rect x="{X(360 + off)}" y="{X(y - 14)}" width="{300 * s}" height="{14 * s}" fill="#5E6A76"/>'
            for w in range(3):
                g += f'<rect x="{X(384 + off + w * 92)}" y="{X(y - 80)}" width="{68 * s}" height="{52 * s}" rx="{5 * s}" fill="#2E4660"/>'
    g += '</g>'
    p.append(g)
    # the charge with its fuse
    p.append(f'<rect x="{X(560)}" y="{X(640)}" width="{170 * s}" height="{150 * s}" rx="{22 * s}" fill="{"#fff" if mono else "#E6402A"}" stroke="{ink}" stroke-width="{14 * s}"/>')
    if not mono:
        p.append(f'<path d="M{X(586)} {X(690)}H{X(704)}M{X(586)} {X(740)}H{X(704)}" stroke="#FFD0C4" stroke-width="{12 * s}" stroke-linecap="round"/>')
    p.append(f'<path d="M{X(645)} {X(640)}C{X(640)} {X(580)} {X(690)} {X(560)} {X(730)} {X(570)}" stroke="{ink}" stroke-width="{14 * s}" fill="none" stroke-linecap="round"/>')
    if not mono:
        p.append(f'<path d="M{X(740)} {X(530)}l{14 * s} {28 * s} {30 * s} {-6 * s} {-18 * s} {24 * s} {22 * s} {20 * s} {-30 * s} {4 * s} {2 * s} {30 * s} {-22 * s} {-20 * s} {-22 * s} {20 * s} {4 * s} {-30 * s} {-30 * s} {-6 * s} {24 * s} {-16 * s}z" fill="#FFF3B0" stroke="#E6402A" stroke-width="{6 * s}" stroke-linejoin="round"/>')
    return "".join(p)

def svg(body, bg=None):
    b = f'<rect width="1024" height="1024" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">{b}{body}</svg>'

files = {"icon.svg": svg(art(1.0), BG), "icon-fg.svg": svg(art(0.7, back=False)), "icon-bg.svg": svg('<rect width="1024" height="1024" fill="#FFC629"/>'), "icon-mono.svg": svg(art(0.7, mono=True, back=False))}
for name, content in files.items():
    open(name, "w").write(content)
    cairosvg.svg2png(bytestring=content.encode(), write_to=name.replace(".svg", ".png"), output_width=1024, output_height=1024)
cairosvg.svg2png(bytestring=files["icon.svg"].encode(), write_to="play-icon-512.png", output_width=512, output_height=512)
print("ok")
