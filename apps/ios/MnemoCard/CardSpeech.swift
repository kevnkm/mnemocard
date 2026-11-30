import AVFoundation
import Foundation
import Observation

/// Text preparation, language resolution, and voice ranking for reading card sides aloud,
/// matching `packages/core/src/speech-text.ts` and `packages/core/src/voices.ts`.
enum CardSpeech {
  private static let silentLabels: Set<String> = ["code", "syntax", "diagram"]
  private static let mathLabels: Set<String> = ["latex", "formula", "equation"]

  private static let noveltyVoiceNames: Set<String> = [
    "eddy", "flo", "grandma", "grandpa", "reed", "rocko", "sandy", "shelley",
    "albert", "bad news", "bahh", "bells", "boing", "bubbles", "cellos", "fred",
    "good news", "jester", "junior", "kathy", "organ", "ralph", "superstar",
    "trinoids", "whisper", "wobble", "zarvox",
  ]

  private static let defaultRegions: [String: String] = [
    "de": "de", "en": "us", "es": "es", "fr": "fr", "it": "it",
    "ja": "jp", "ko": "kr", "nl": "nl", "pt": "br", "ru": "ru",
    "ar": "sa", "hi": "in", "th": "th", "el": "gr", "he": "il",
  ]

  /// Whether a card side has anything worth reading aloud or playing.
  static func canSpeak(label: String, text: String) -> Bool {
    if silentLabels.contains(label.lowercased()) { return false }
    return !cleanForSpeech(text, label: label).isEmpty
  }

  static func canSpeak(_ face: CardFace) -> Bool {
    switch face.kind {
    case .image: return false
    case .audio: return !face.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    case .text: return canSpeak(label: face.label, text: face.text)
    }
  }

  /// Normalizes a field language tag for `AVSpeechSynthesisVoice` and falls back to script
  /// detection when no non-English language is configured (e.g. default "en" on CJK cards).
  static func resolveLanguage(for text: String, configuredLang: String?) -> String {
    let normalized = speechTag(configuredLang)
    if let normalized {
      let lower = normalized.lowercased()
      if lower != "auto" && lower != "en" && !lower.hasPrefix("en-") {
        return normalized
      }
    }

    if matches(text, pattern: "[\\u3040-\\u309F\\u30A0-\\u30FF\\u31F0-\\u31FF]") { return "ja-JP" }
    if matches(text, pattern: "[\\uAC00-\\uD7AF\\u1100-\\u11FF\\u3130-\\u318F]") { return "ko-KR" }
    if matches(text, pattern: "[\\u4E00-\\u9FFF\\u3400-\\u4DBF]") { return "zh-CN" }
    if matches(text, pattern: "[\\u0600-\\u06FF\\u0750-\\u077F]") { return "ar-SA" }
    if matches(text, pattern: "[\\u0400-\\u04FF]") { return "ru-RU" }
    if matches(text, pattern: "[\\u0900-\\u097F]") { return "hi-IN" }
    if matches(text, pattern: "[\\u0E00-\\u0E7F]") { return "th-TH" }
    if matches(text, pattern: "[\\u0370-\\u03FF]") { return "el-GR" }
    if matches(text, pattern: "[\\u0590-\\u05FF]") { return "he-IL" }

    return normalized ?? "en-US"
  }

  /// Maps stored BCP-47 tags (like `zh-Hans`, `zh-Hant`, `ja`) to speech engine region tags.
  static func speechTag(_ raw: String?) -> String? {
    guard let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty
    else { return nil }
    let normalized = trimmed.replacingOccurrences(of: "_", with: "-")
    let parts = normalized.lowercased().split(separator: "-").map(String.init)
    guard let base = parts.first else { return nil }
    if base == "zh" {
      let traditional = parts.dropFirst().contains { ["hant", "tw", "hk", "mo"].contains($0) }
      return traditional ? "zh-TW" : "zh-CN"
    }
    if parts.count == 1, let region = defaultRegions[base] {
      return "\(base)-\(region.uppercased())"
    }
    return normalized
  }

  /// Picks the highest-quality non-novelty system voice for `language`.
  static func pickVoice(for language: String) -> AVSpeechSynthesisVoice? {
    let wanted = splitTag(language)
    let region = wanted.region ?? defaultRegions[wanted.base]

    let candidates = AVSpeechSynthesisVoice.speechVoices().filter { voice in
      let tag = splitTag(voice.language)
      guard tag.base == wanted.base else { return false }
      if wanted.base == "zh", tag.region != region { return false }
      return !isNovelty(voice)
    }

    let best = candidates.max { a, b in
      let left = voiceRank(a, wantedRegion: region)
      let right = voiceRank(b, wantedRegion: region)
      return left.lexicographicallyPrecedes(right)
    }
    return best ?? AVSpeechSynthesisVoice(language: language)
  }

  /// Strips markdown, URLs, emoji, and converts LaTeX/inline math into spoken text.
  static func cleanForSpeech(_ raw: String, label: String = "") -> String {
    var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    if text.isEmpty { return "" }

    if mathLabels.contains(label.lowercased()) {
      text = stripMathDelimiters(text)
      text = latexToSpeech(text)
    } else {
      text = replaceInlineMath(text)
    }

    // Markdown links [label](url) -> label
    text = replacing(text, pattern: "\\[([^\\]]+)\\]\\([^)]+\\)", with: "$1")
    // Bare URLs
    text = replacing(text, pattern: "https?://\\S+", with: "")
    // Leading headings, bullets, blockquotes
    text = replacing(text, pattern: "(?m)^\\s{0,3}(?:#{1,6}|[-*+•]|\\d+[.)]|>)\\s+", with: "")
    // Inline markdown emphasis / strikethrough / code
    text = replacing(text, pattern: "(\\*\\*|__|\\*|_|`|~~)(\\S(?:.*?\\S)?)\\1", with: "$2")
    text = text.replacingOccurrences(of: "`", with: "")
    // Remove emoji / pictographs
    text = String(
      text.unicodeScalars.filter { scalar in
        !(scalar.properties.isEmojiPresentation
          || scalar.value == 0xFE0F
          || scalar.value == 0x200D)
      })
    // Turn line breaks into sentence pauses
    text = replacing(text, pattern: "([^\\s.!?。！？,;:、，])\\s*\\n+\\s*", with: "$1. ")
    text = replacing(text, pattern: "\\s+", with: " ")
    return text.trimmingCharacters(in: .whitespacesAndNewlines)
  }

  // MARK: - Helpers

  private static func splitTag(_ tag: String) -> (base: String, region: String?) {
    let parts = tag.lowercased().replacingOccurrences(of: "_", with: "-").split(separator: "-")
    let base = parts.first.map(String.init) ?? ""
    let region = parts.count > 1 ? parts.last.map(String.init) : nil
    return (base, region)
  }

  private static func isNovelty(_ voice: AVSpeechSynthesisVoice) -> Bool {
    let baseName = voice.name.components(separatedBy: " (").first?
      .trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
    return noveltyVoiceNames.contains(baseName)
      || voice.identifier.lowercased().contains("eloquence")
  }

  private static func voiceRank(_ voice: AVSpeechSynthesisVoice, wantedRegion: String?) -> [Int] {
    let quality: Int
    switch voice.quality {
    case .premium: quality = 3
    case .enhanced: quality = 2
    default: quality = 1
    }
    let regionMatch = splitTag(voice.language).region == wantedRegion ? 1 : 0
    return [quality, regionMatch]
  }

  private static func stripMathDelimiters(_ text: String) -> String {
    var s = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if s.hasPrefix("$$"), s.hasSuffix("$$"), s.count >= 4 {
      s = String(s.dropFirst(2).dropLast(2))
    } else if s.hasPrefix("$"), s.hasSuffix("$"), s.count >= 2 {
      s = String(s.dropFirst().dropLast())
    } else if (s.hasPrefix("\\(") && s.hasSuffix("\\)"))
      || (s.hasPrefix("\\[") && s.hasSuffix("\\]"))
    {
      s = String(s.dropFirst(2).dropLast(2))
    }
    return s
  }

  private static func replaceInlineMath(_ text: String) -> String {
    guard let regex = try? NSRegularExpression(pattern: "\\$([^$\\n]+)\\$") else { return text }
    let ns = text as NSString
    let matches = regex.matches(in: text, range: NSRange(location: 0, length: ns.length))
    guard !matches.isEmpty else { return text }
    var result = text
    for match in matches.reversed() {
      let inner = ns.substring(with: match.range(at: 1))
      let spoken = latexToSpeech(inner)
      if let range = Range(match.range, in: result) {
        result.replaceSubrange(range, with: spoken)
      }
    }
    return result
  }

  private static func latexToSpeech(_ src: String) -> String {
    var s = src
    // Simple fractions \frac{a}{b} -> a over b
    s = replacing(s, pattern: "\\\\[dt]?frac\\{([^{}]+)\\}\\{([^{}]+)\\}", with: "$1 over $2")
    // Square roots \sqrt{x} -> the square root of x
    s = replacing(s, pattern: "\\\\sqrt\\{([^{}]+)\\}", with: "the square root of $1")
    // Common commands
    let replacements: [(String, String)] = [
      ("\\times", " times "), ("\\cdot", " times "), ("\\div", " divided by "),
      ("\\pm", " plus or minus "), ("\\leq", " is less than or equal to "),
      ("\\le", " is less than or equal to "), ("\\geq", " is greater than or equal to "),
      ("\\ge", " is greater than or equal to "), ("\\neq", " is not equal to "),
      ("\\ne", " is not equal to "), ("\\approx", " is approximately "),
      ("\\infty", " infinity "), ("\\rightarrow", " to "), ("\\to", " to "),
      ("\\Rightarrow", " implies "), ("\\implies", " implies "),
      ("\\sum", " the sum of "), ("\\int", " the integral of "),
      ("\\pi", " pi "), ("\\theta", " theta "), ("\\alpha", " alpha "),
      ("\\beta", " beta "), ("\\gamma", " gamma "), ("\\delta", " delta "),
      ("\\lambda", " lambda "), ("\\sigma", " sigma "), ("\\omega", " omega "),
      ("\\sin", " sine "), ("\\cos", " cosine "), ("\\tan", " tangent "),
      ("\\log", " log "), ("\\ln", " natural log "),
    ]
    for (cmd, spoken) in replacements {
      s = s.replacingOccurrences(of: cmd, with: spoken)
    }
    // Strip remaining LaTeX formatting commands (\text{...}, \left, \right, etc.)
    s = replacing(s, pattern: "\\\\(?:left|right|displaystyle|textstyle)\\b", with: "")
    s = replacing(s, pattern: "\\\\[a-zA-Z]+", with: " ")
    // Exponents ^2, ^3, ^{n}
    s = replacing(s, pattern: "\\^\\{?2\\}?", with: " squared ")
    s = replacing(s, pattern: "\\^\\{?3\\}?", with: " cubed ")
    s = replacing(s, pattern: "\\^\\{([^}]+)\\}", with: " to the power of $1 ")
    s = replacing(s, pattern: "\\^([a-zA-Z0-9])", with: " to the power of $1 ")
    // Basic operators
    s = s.replacingOccurrences(of: "=", with: " equals ")
    s = s.replacingOccurrences(of: "+", with: " plus ")
    s = s.replacingOccurrences(of: "{", with: " ")
    s = s.replacingOccurrences(of: "}", with: " ")
    return replacing(s, pattern: "\\s+", with: " ").trimmingCharacters(in: .whitespacesAndNewlines)
  }

  private static func matches(_ text: String, pattern: String) -> Bool {
    text.range(of: pattern, options: .regularExpression) != nil
  }

  private static func replacing(_ text: String, pattern: String, with template: String) -> String {
    text.replacingOccurrences(of: pattern, with: template, options: .regularExpression)
  }
}

/// Speaks card sides on iOS using `AVSpeechSynthesizer` with smart language detection and voice
/// selection. Tapping the same side again while speaking stops playback.
@MainActor
@Observable
final class CardSpeaker {
  private(set) var speakingText: String?

  private let synthesizer = AVSpeechSynthesizer()
  private let delegateProxy: DelegateProxy
  private var audioPlayer: AVPlayer?
  private var audioEndObserver: NSObjectProtocol?

  init() {
    let proxy = DelegateProxy()
    delegateProxy = proxy
    synthesizer.delegate = proxy
    proxy.onDone = { [weak self] in
      Task { @MainActor in
        self?.speakingText = nil
      }
    }
  }

  func speak(_ face: CardFace, toggle: Bool = true) {
    switch face.kind {
    case .image:
      stop()
    case .audio:
      playAudio(urlString: face.text, toggle: toggle)
    case .text:
      speak(text: face.text, label: face.label, lang: face.lang, toggle: toggle)
    }
  }

  func playAudio(urlString: String, toggle: Bool = true) {
    let trimmed = urlString.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty, let url = URL(string: trimmed) else {
      stop()
      return
    }
    if toggle && speakingText == trimmed {
      stop()
      return
    }

    stop()

    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playback, mode: .default, options: [.duckOthers])
    try? session.setActive(true, options: .notifyOthersOnDeactivation)

    let item = AVPlayerItem(url: url)
    let player = AVPlayer(playerItem: item)
    audioPlayer = player
    speakingText = trimmed
    audioEndObserver = NotificationCenter.default.addObserver(
      forName: .AVPlayerItemDidPlayToEndTime, object: item, queue: .main
    ) { [weak self] _ in
      Task { @MainActor in
        if self?.speakingText == trimmed {
          self?.stop()
        }
      }
    }
    player.play()
  }

  func speak(text: String, label: String, lang: String? = nil, toggle: Bool = true) {
    let spoken = CardSpeech.cleanForSpeech(text, label: label)
    guard !spoken.isEmpty, CardSpeech.canSpeak(label: label, text: text) else {
      stop()
      return
    }

    if toggle && speakingText == text {
      stop()
      return
    }

    stop()

    let session = AVAudioSession.sharedInstance()
    try? session.setCategory(.playback, mode: .spokenAudio, options: [.duckOthers])
    try? session.setActive(true, options: .notifyOthersOnDeactivation)

    let language = CardSpeech.resolveLanguage(for: spoken, configuredLang: lang)
    let utterance = AVSpeechUtterance(string: spoken)
    utterance.voice = CardSpeech.pickVoice(for: language)
    utterance.rate = 0.48
    speakingText = text
    synthesizer.speak(utterance)
  }

  func stop() {
    if synthesizer.isSpeaking {
      synthesizer.stopSpeaking(at: .immediate)
    }
    if let observer = audioEndObserver {
      NotificationCenter.default.removeObserver(observer)
      audioEndObserver = nil
    }
    audioPlayer?.pause()
    audioPlayer = nil
    speakingText = nil
  }

  private final class DelegateProxy: NSObject, AVSpeechSynthesizerDelegate, @unchecked Sendable {
    var onDone: (() -> Void)?

    func speechSynthesizer(
      _ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance
    ) {
      onDone?()
    }

    func speechSynthesizer(
      _ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance
    ) {
      onDone?()
    }
  }
}
