// Bake public-domain references into 6-bit glyph densities. No image decoder runs in Ripple.
// swift scripts/custom-frontend/art-fields.swift <sky|night|wave> <source.jpg> > field.txt
// sky    https://commons.wikimedia.org/wiki/File:Van_Gogh_-_Starry_Night_-_Google_Art_Project.jpg
// night  https://commons.wikimedia.org/wiki/File:Vincent_van_Gogh_-_Starry_Night_-_Google_Art_Project.jpg
// wave   https://www.metmuseum.org/art/collection/search/45434 (DP130155)
import Foundation
import CoreGraphics
import ImageIO

let mode = CommandLine.arguments[1]
let url = URL(fileURLWithPath: CommandLine.arguments[2])
let source = CGImageSourceCreateWithURL(url as CFURL, nil)!
let image = CGImageSourceCreateImageAtIndex(source, 0, nil)!
let width = 480, height = 320
let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
    bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
    bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
context.interpolationQuality = .high
context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
let bytes = context.data!.assumingMemoryBound(to: UInt8.self)
let alphabet = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_")
for y in 0..<height {
    var row = ""
    for x in 0..<width {
        let p = bytes.advanced(by: (y * width + x) * 4)
        let r = Double(p[0])/255, g = Double(p[1])/255, b = Double(p[2])/255
        let luminance = 0.3*r + 0.55*g + 0.15*b
        let density: Double
        switch mode {
        case "wave":
            // Separate indigo ink and white foam from the warm paper.
            density = 0.76*(1-luminance) + 0.46*(b-r) + max(0, b-0.84)*2.1
        case "night": density = (luminance-0.09)*1.6 + max(0,r-b)*0.43
        case "sky": density = (luminance-0.14)*1.21 + max(0,r-b)*0.32
        default: fatalError("Unknown painting")
        }
        row.append(alphabet[min(63, max(0, Int((density*63).rounded())))])
    }
    print(row)
}
