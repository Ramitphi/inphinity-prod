import SwiftUI
import UIKit
import InphinityKit

/// The web app's ledger palette (src/index.css), with dark tokens of our own. Shared by the app and the widgets.
enum Ink {
    /// Page background: #FFFFFF / #0A0A0A.
    static let paper = dynamic(light: 0xFFFFFF, dark: 0x0A0A0A)
    /// Text and rules: #0A0A0A / #F2F2F2.
    static let ink = dynamic(light: 0x0A0A0A, dark: 0xF2F2F2)
    /// Card and chip fill: #F4F4F4 / #171717.
    static let wash = dynamic(light: 0xF4F4F4, dark: 0x171717)
    /// Secondary text, 4.5:1 or better on paper and wash in both modes.
    static let muted = dynamic(light: 0x5F5F5F, dark: 0xA3A3A3)
    /// Signal blue, the brand colour, the same #1A1AFF in both modes (as on inphinity.trade): solid buttons, bars,
    /// markers, selected borders. White on it is 8.6:1. (Dark mode used a lifted #7C7CFF, which read as purple.)
    static let signal = Color(UIColor(hex: 0x1A1AFF))
    static let onSignal = Color(UIColor(hex: 0xFFFFFF))
    /// Blue *text and icons* (links, the app tint, a ticked box). #1A1AFF on near-black is only ~2.3:1, too dark to
    /// read, so in dark mode these are ink-white and the blue stays for solid fills, as the website does.
    static let accent = dynamic(light: 0x1A1AFF, dark: 0xF2F2F2)
    static let gain = dynamic(light: 0x17794A, dark: 0x4CC38A)
    static let gainWash = dynamic(light: 0xEAF4EE, dark: 0x0F2A1D)
    static let loss = dynamic(light: 0xB3372B, dark: 0xFF7A6B)
    static let lossWash = dynamic(light: 0xF9ECE9, dark: 0x2E1512)

    /// Cards on a page: the page sits back (wash / near-black), the card's face comes forward, and a hard offset
    /// block under it gives the lift. In dark mode the face is lighter than the page and the block a dark grey.
    static let canvas = dynamic(light: 0xF4F4F4, dark: 0x050505)
    static let card = dynamic(light: 0xFFFFFF, dark: 0x161616)
    static let cardEdge = dynamic(light: 0x0A0A0A, dark: 0x3D3D3D)
    static let cardShadow = dynamic(light: 0x0A0A0A, dark: 0x2A2A2A)

    /// Hairlines under the nav bar and in menus.
    static let hair = dynamic(light: 0xD6D6D6, dark: 0x2E2E2E)
    /// Text on a distribution-bar segment: always dark, since every segment is a light grey (web DECISIONS §32).
    static let barText = Color(UIColor(hex: 0x0A0A0A))

    /// A distribution bar's segment `i` of `n` (largest first): grey to white in light mode, mid grey to light grey in
    /// dark mode. Never ink, which is kept for actions and selected states (web DECISIONS §32).
    static func tone(_ i: Int, of n: Int) -> Color {
        let t = n <= 1 ? 1.0 : Double(i) / Double(n - 1)
        return Color(UIColor { tc in
            let (a, b): (CGFloat, CGFloat) = tc.userInterfaceStyle == .dark ? (0x5C / 255, 0xD9 / 255) : (0xA8 / 255, 1)
            return UIColor(white: a + (b - a) * CGFloat(t), alpha: 1)
        })
    }

    /// The basket map's block `i` of `n` (largest first): ink down to paper in light mode, the reverse in dark mode,
    /// with white text on the dark half and ink text on the light half (the web's basket map).
    static func mapShade(_ i: Int, of n: Int) -> (fill: Color, text: Color) {
        let t = n <= 1 ? 0.0 : CGFloat(i) / CGFloat(n - 1)
        func level(_ dark: Bool) -> CGFloat { dark ? (242 - 202 * t) / 255 : (10 + 235 * t) / 255 }
        let fill = Color(UIColor { UIColor(white: level($0.userInterfaceStyle == .dark), alpha: 1) })
        let text = Color(UIColor { level($0.userInterfaceStyle == .dark) < 115 / 255 ? .white : UIColor(hex: 0x0A0A0A) })
        return (fill, text)
    }

    static func dynamic(light: UInt32, dark: UInt32) -> Color {
        Color(UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) })
    }

    /// Green, red or muted for a change, as on the web (DECISIONS §33).
    static func change(_ pct: Double?) -> Color {
        switch NavMath.direction(pct) {
        case .up: gain
        case .down: loss
        case .flat: muted
        }
    }

    static func changeWash(_ pct: Double?) -> Color {
        switch NavMath.direction(pct) {
        case .up: gainWash
        case .down: lossWash
        case .flat: wash
        }
    }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
                  blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}

/// Space Grotesk for text and JetBrains Mono for numbers, bundled (SIL Open Font License 1.1, see Resources/Fonts).
/// `relativeTo` keeps Dynamic Type working; if a font failed to load, SwiftUI falls back to the system font.
extension Font {
    enum Weight3 { case regular, medium, bold }

    static func grotesk(_ size: CGFloat, _ weight: Weight3 = .regular, relativeTo style: TextStyle = .body) -> Font {
        let name = switch weight {
        case .regular: "SpaceGrotesk-Regular"
        case .medium: "SpaceGrotesk-Medium"
        case .bold: "SpaceGrotesk-Bold"
        }
        return .custom(name, size: size, relativeTo: style)
    }

    static func mono(_ size: CGFloat, _ weight: Weight3 = .regular, relativeTo style: TextStyle = .body) -> Font {
        let name = switch weight {
        case .regular: "JetBrainsMonoRoman-Regular"
        case .medium: "JetBrainsMonoRoman-Medium"
        case .bold: "JetBrainsMonoRoman-Bold"
        }
        return .custom(name, size: size, relativeTo: style)
    }
}
