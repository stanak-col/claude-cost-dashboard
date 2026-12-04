//
//  Génère l'icône de l'app : un histogramme empilé aux couleurs du dashboard,
//  qui raconte la même chose que la vue d'ensemble — la lecture de cache (bleu)
//  écrase les autres postes.
//
//  Usage : swift mac/make-icon.swift <dossier.iconset>
//

import AppKit

let outputDirectory = CommandLine.arguments.count > 1
    ? URL(fileURLWithPath: CommandLine.arguments[1])
    : URL(fileURLWithPath: "build/icon.iconset")

try? FileManager.default.createDirectory(at: outputDirectory, withIntermediateDirectories: true)

/// Les trois postes dominants, dans l'ordre de couleur du dashboard.
let series: [NSColor] = [
    NSColor(srgbRed: 0.224, green: 0.529, blue: 0.898, alpha: 1),  // #3987e5 lecture cache
    NSColor(srgbRed: 0.851, green: 0.349, blue: 0.149, alpha: 1),  // #d95926 écriture cache
    NSColor(srgbRed: 0.098, green: 0.620, blue: 0.439, alpha: 1),  // #199e70 sortie
]

/// Hauteur totale de chaque barre, puis répartition entre les trois postes.
let bars: [(height: CGFloat, split: [CGFloat])] = [
    (0.42, [0.58, 0.26, 0.16]),
    (0.68, [0.60, 0.25, 0.15]),
    (0.97, [0.62, 0.24, 0.14]),
]

func drawIcon(size: CGFloat) -> NSImage {
    let image = NSImage(size: NSSize(width: size, height: size))
    image.lockFocus()
    guard let context = NSGraphicsContext.current?.cgContext else {
        image.unlockFocus()
        return image
    }

    context.setShouldAntialias(true)

    // Fond : squircle sombre, léger dégradé pour ne pas paraître plat.
    let inset = size * 0.055
    let rect = CGRect(x: inset, y: inset, width: size - inset * 2, height: size - inset * 2)
    let plate = NSBezierPath(roundedRect: rect, xRadius: rect.width * 0.223, yRadius: rect.width * 0.223)
    plate.addClip()

    let gradient = NSGradient(
        colors: [
            NSColor(srgbRed: 0.157, green: 0.157, blue: 0.153, alpha: 1),
            NSColor(srgbRed: 0.055, green: 0.055, blue: 0.055, alpha: 1),
        ],
    )
    gradient?.draw(in: rect, angle: 285)

    // Ligne de base, aussi discrète que dans les graphiques.
    let plotBottom = rect.minY + rect.height * 0.21
    let plotHeight = rect.height * 0.60
    NSColor(srgbRed: 0.537, green: 0.529, blue: 0.506, alpha: 0.55).setFill()
    CGRect(x: rect.minX + rect.width * 0.14, y: plotBottom - size * 0.008,
           width: rect.width * 0.72, height: max(size * 0.008, 0.5)).fill()

    // Barres empilées, avec l'écart de fond entre segments.
    let barWidth = rect.width * 0.155
    let gap = rect.width * 0.085
    let totalWidth = barWidth * 3 + gap * 2
    var x = rect.midX - totalWidth / 2
    // Écart ténu entre segments : assez pour les séparer, pas assez pour que le
    // segment de tête paraisse détaché de sa barre.
    let segmentGap = max(size * 0.006, 0.4)
    let radius = min(barWidth * 0.13, size * 0.028)

    for bar in bars {
        var y = plotBottom
        let barHeight = plotHeight * bar.height
        for (index, share) in bar.split.enumerated() {
            let segmentHeight = barHeight * share
            let isTop = index == bar.split.count - 1
            let box = CGRect(x: x, y: y, width: barWidth,
                             height: max(segmentHeight - segmentGap, size * 0.006))
            let path = NSBezierPath(
                roundedRect: box,
                xRadius: isTop ? radius : 0,
                yRadius: isTop ? radius : 0,
            )
            series[index].setFill()
            path.fill()
            y += segmentHeight
        }
        x += barWidth + gap
    }

    image.unlockFocus()
    return image
}

/// Écrit un PNG à la taille de pixel demandée.
func write(pixels: Int, name: String) {
    let image = drawIcon(size: CGFloat(pixels))
    guard let tiff = image.tiffRepresentation,
          let rep = NSBitmapImageRep(data: tiff),
          let png = rep.representation(using: .png, properties: [:]) else { return }
    try? png.write(to: outputDirectory.appendingPathComponent(name))
}

for base in [16, 32, 128, 256, 512] {
    write(pixels: base, name: "icon_\(base)x\(base).png")
    write(pixels: base * 2, name: "icon_\(base)x\(base)@2x.png")
}

print("iconset écrit dans \(outputDirectory.path)")
