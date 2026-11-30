import JavaScriptCore
import SwiftUI
import WebKit

/// Card text that can hold math, rendered like `MathText` in the web app: a field labelled
/// "latex" is one display expression, and other text renders math between `$...$` (inline) or
/// `$$...$$` (display). Text without math stays a plain `Text`, so it costs nothing extra.
struct MathText: View {
  let text: String
  var isLatex = false
  var style: Font.TextStyle = .body
  var weight: Font.Weight = .regular
  var secondary = false

  @Environment(\.multilineTextAlignment) private var alignment
  @Environment(\.colorScheme) private var colorScheme
  @Environment(\.dynamicTypeSize) private var dynamicTypeSize
  @State private var height: CGFloat?

  var body: some View {
    if let segments = MathSegment.split(text, isLatex: isLatex) {
      MathWebView(html: html(segments), height: $height)
        .frame(height: height ?? pointSize * 1.6)
        .frame(maxWidth: .infinity)
        .accessibilityElement()
        .accessibilityLabel(text)
    } else {
      Text(text)
        .font(.system(style, weight: weight))
        .foregroundStyle(secondary ? .secondary : .primary)
    }
  }

  /// The size `style` has at the current Dynamic Type setting.
  private var pointSize: CGFloat {
    let traits = UITraitCollection(preferredContentSizeCategory: UIContentSizeCategory(dynamicTypeSize))
    return UIFont.preferredFont(forTextStyle: style.uiTextStyle, compatibleWith: traits).pointSize
  }

  private func html(_ segments: [MathSegment]) -> String {
    let color = (secondary ? UIColor.secondaryLabel : UIColor.label).css(for: colorScheme)
    let body = segments.map { segment in
      switch segment {
      case .text(let text): text.htmlEscaped
      case .math(let latex, let display):
        MathRenderer.mathML(latex, display: display, errorColor: color) ?? latex.htmlEscaped
      }
    }.joined()
    let align: String =
      switch alignment {
      case .leading: "left"
      case .center: "center"
      case .trailing: "right"
      }
    return """
      <!doctype html><html><head>
      <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
      <style>
      html,body{margin:0;padding:0;background:transparent;-webkit-text-size-adjust:100%}
      #c{color:\(color);font:\(weight.css) \(pointSize)px -apple-system,system-ui,sans-serif;
      text-align:\(align);overflow-wrap:anywhere;white-space:pre-wrap}
      math{font-size:1.15em;white-space:normal}
      math[display=block]{margin:0.2em 0}
      </style></head><body><div id="c">\(body)</div><script>
      var c=document.getElementById('c');
      function post(){window.webkit.messageHandlers.size.postMessage(c.getBoundingClientRect().height);}
      new ResizeObserver(post).observe(c);
      window.addEventListener('load',post);
      post();
      </script></body></html>
      """
  }
}

/// Text and math pieces of a card's text.
enum MathSegment: Equatable {
  case text(String)
  case math(String, display: Bool)

  /// The pieces of `text`, or nil when it has no math.
  static func split(_ text: String, isLatex: Bool) -> [MathSegment]? {
    if isLatex {
      let latex = text.trimmingCharacters(in: .whitespacesAndNewlines)
      return latex.isEmpty ? nil : [.math(latex, display: true)]
    }
    guard text.contains("$") else { return nil }
    var segments: [MathSegment] = []
    var rest = Substring(text)
    // `$$...$$` first, so its dollars aren't read as two empty inline pieces.
    while let match = rest.firstMatch(of: #/\$\$([^$]+)\$\$|\$([^$\n]+)\$/#) {
      let before = rest[..<match.range.lowerBound]
      if !before.isEmpty { segments.append(.text(String(before))) }
      if let display = match.output.1 {
        segments.append(.math(String(display), display: true))
      } else if let inline = match.output.2 {
        segments.append(.math(String(inline), display: false))
      }
      rest = rest[match.range.upperBound...]
    }
    guard segments.contains(where: { if case .math = $0 { true } else { false } }) else {
      return nil
    }
    if !rest.isEmpty { segments.append(.text(String(rest))) }
    return segments
  }
}

/// Turns LaTeX into MathML with the bundled KaTeX (katex.min.js), the library the web app uses.
/// It runs once in a JavaScriptCore context, so each piece of math is a cached function call.
enum MathRenderer {
  private static let katex: JSValue? = {
    guard let url = Bundle.main.url(forResource: "katex.min", withExtension: "js"),
      let script = try? String(contentsOf: url, encoding: .utf8),
      let context = JSContext()
    else { return nil }
    context.evaluateScript(script)
    guard let katex = context.objectForKeyedSubscript("katex"), !katex.isUndefined else {
      return nil
    }
    return katex
  }()

  private static var cache: [String: String] = [:]

  static func mathML(_ latex: String, display: Bool, errorColor: String) -> String? {
    let key = "\(display)|\(errorColor)|\(latex)"
    if let cached = cache[key] { return cached }
    let options: [String: Any] = [
      "throwOnError": false,
      "displayMode": display,
      // WebKit draws MathML itself, so KaTeX's fonts and CSS don't need bundling.
      "output": "mathml",
      // Bad LaTeX shows as plain text rather than red.
      "errorColor": errorColor,
    ]
    guard let result = katex?.invokeMethod("renderToString", withArguments: [latex, options]),
      result.isString, let html = result.toString()
    else { return nil }
    cache[key] = html
    return html
  }
}

/// Shows rendered math and reports its height. It ignores touches, so taps and swipes reach the
/// views around it.
private struct MathWebView: UIViewRepresentable {
  let html: String
  @Binding var height: CGFloat?

  func makeCoordinator() -> Coordinator { Coordinator(height: $height) }

  func makeUIView(context: Context) -> WKWebView {
    let configuration = WKWebViewConfiguration()
    configuration.userContentController.add(context.coordinator, name: "size")
    let web = WKWebView(frame: .zero, configuration: configuration)
    web.isOpaque = false
    web.backgroundColor = .clear
    web.scrollView.backgroundColor = .clear
    web.scrollView.isScrollEnabled = false
    web.isUserInteractionEnabled = false
    return web
  }

  func updateUIView(_ web: WKWebView, context: Context) {
    context.coordinator.height = $height
    guard context.coordinator.html != html else { return }
    context.coordinator.html = html
    web.loadHTMLString(html, baseURL: nil)
  }

  static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
    web.configuration.userContentController.removeScriptMessageHandler(forName: "size")
  }

  final class Coordinator: NSObject, WKScriptMessageHandler {
    var height: Binding<CGFloat?>
    var html: String?

    init(height: Binding<CGFloat?>) { self.height = height }

    func userContentController(
      _ controller: WKUserContentController, didReceive message: WKScriptMessage
    ) {
      guard let value = message.body as? Double, value > 0 else { return }
      let rounded = CGFloat(value.rounded(.up))
      if height.wrappedValue != rounded { height.wrappedValue = rounded }
    }
  }
}

extension Font.TextStyle {
  fileprivate var uiTextStyle: UIFont.TextStyle {
    switch self {
    case .largeTitle: .largeTitle
    case .title: .title1
    case .title2: .title2
    case .title3: .title3
    case .headline: .headline
    case .subheadline: .subheadline
    case .callout: .callout
    case .footnote: .footnote
    case .caption: .caption1
    case .caption2: .caption2
    default: .body
    }
  }
}

extension Font.Weight {
  fileprivate var css: Int {
    switch self {
    case .ultraLight: 200
    case .thin: 100
    case .light: 300
    case .medium: 500
    case .semibold: 600
    case .bold: 700
    case .heavy: 800
    case .black: 900
    default: 400
    }
  }
}

extension UIColor {
  /// This color as CSS, in the given appearance.
  fileprivate func css(for scheme: ColorScheme) -> String {
    let resolved = resolvedColor(
      with: UITraitCollection(userInterfaceStyle: scheme == .dark ? .dark : .light))
    var red: CGFloat = 0
    var green: CGFloat = 0
    var blue: CGFloat = 0
    var alpha: CGFloat = 0
    resolved.getRed(&red, green: &green, blue: &blue, alpha: &alpha)
    return "rgba(\(Int(red * 255)),\(Int(green * 255)),\(Int(blue * 255)),\(alpha))"
  }
}

extension String {
  fileprivate var htmlEscaped: String {
    replacingOccurrences(of: "&", with: "&amp;")
      .replacingOccurrences(of: "<", with: "&lt;")
      .replacingOccurrences(of: ">", with: "&gt;")
  }
}

#Preview {
  VStack(spacing: 24) {
    MathText(text: "$\\frac{d}{dx}\\left[f(g(x))\\right]$", style: .largeTitle, weight: .bold)
    MathText(text: "The derivative of $x^2$ is $2x$.", style: .title3)
    MathText(text: "No math here", style: .title3)
  }
  .multilineTextAlignment(.center)
  .padding()
}
