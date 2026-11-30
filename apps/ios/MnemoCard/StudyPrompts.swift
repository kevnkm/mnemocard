import Foundation

/// Grades a typed answer by meaning. Mirrors `buildEvaluateRecallPrompt` and
/// `normalizeRecallOutput` in packages/ai/src/prompts.ts.
enum RecallPrompt {
  struct Grade: Equatable {
    var score: Double
    var isCorrect: Bool
    var feedback: String
    var memoryTip: String
  }

  static let instructions =
    "You are MnemoCard, an encouraging active-recall tutor. Reply with a single valid JSON object only: no markdown fences, no commentary."

  static func build(term: String, expected: String, answer: String, language: String = "English")
    -> String
  {
    """
    Grade the learner's free-recall answer semantically in \(language).
    Prompt/Term: \(term)
    Expected Meaning: \(expected)
    Learner Answer: \(answer)
    Return ONLY valid JSON:
    {"score":0.85,"isCorrect":true,"feedback":"1 concise encouraging sentence","memoryTip":"1 brief retention nudge"}
    """
  }

  static func parse(_ text: String) throws -> Grade {
    guard let object = JSONReply.object(in: text) else { throw JSONReply.ParseError() }
    let rawScore = (object["score"] as? NSNumber)?.doubleValue
    let score = rawScore.map { min(1, max(0, $0)) } ?? 0.5
    let feedback = (object["feedback"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
    return Grade(
      score: score,
      isCorrect: object["isCorrect"] as? Bool ?? (score >= 0.7),
      feedback: feedback?.isEmpty == false ? feedback! : "Good effort — compare with the definition.",
      memoryTip: (object["memoryTip"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines)
        ?? "")
  }
}

/// One personal memory hook for a card. Mirrors `buildCardMnemonicPrompt` and
/// `normalizeCardMnemonic` in packages/ai/src/prompts.ts.
enum MnemonicPrompt {
  static let instructions = DeckPrompt.instructions
  private static let maxInterests = 8

  static func build(
    term: String, definition: String, interests: [String], language: String = "English"
  ) -> String {
    let interests = interests
      .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
      .filter { !$0.isEmpty }
      .prefix(maxInterests)
    let imagery =
      interests.isEmpty
      ? "Use vivid, concrete everyday imagery. Use a sound-alike, story, acronym or analogy, whichever fits best."
      : "Set it in a scene from one of the learner's interests: \(interests.joined(separator: ", ")). A sound-alike, story, acronym or analogy can carry it, whichever fits best, but the scene must come from an interest."
    return """
      Write one vivid, memorable mnemonic in \(language) that links the term to its meaning.
      \(imagery)
      Keep it to one or two sentences and keep the facts accurate.
      Term: \(term)
      Meaning: \(definition)
      Return ONLY valid JSON:
      {"mnemonic":"One or two sentence memory hook"}
      """
  }

  static func parse(_ text: String) throws -> String {
    let mnemonic = (JSONReply.object(in: text)?["mnemonic"] as? String)?
      .trimmingCharacters(in: .whitespacesAndNewlines)
    guard let mnemonic, !mnemonic.isEmpty else { throw JSONReply.ParseError() }
    return mnemonic
  }
}

/// Reads the JSON object out of a model reply, like `extractJsonObject` in prompts.ts.
enum JSONReply {
  struct ParseError: LocalizedError {
    var errorDescription: String? { "The model's reply wasn't valid. Try again." }
  }

  static func object(in text: String) -> [String: Any]? {
    guard let start = text.firstIndex(of: "{"), let end = text.lastIndex(of: "}"), start < end
    else { return nil }
    return (try? JSONSerialization.jsonObject(with: Data(text[start...end].utf8)))
      as? [String: Any]
  }
}

extension HybridAI {
  func gradeRecall(term: String, expected: String, answer: String) async throws -> RecallPrompt.Grade
  {
    let response = try await generate(
      prompt: RecallPrompt.build(term: term, expected: expected, answer: answer),
      instructions: RecallPrompt.instructions)
    return try RecallPrompt.parse(response.text)
  }

  func cardMnemonic(term: String, definition: String, interests: [String]) async throws -> String {
    let response = try await generate(
      prompt: MnemonicPrompt.build(term: term, definition: definition, interests: interests),
      instructions: MnemonicPrompt.instructions)
    return try MnemonicPrompt.parse(response.text)
  }
}
