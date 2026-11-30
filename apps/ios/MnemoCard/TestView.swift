import SwiftUI

/// A question asking for a card's definition. Built like `generateTest` in
/// packages/core/src/test.ts, without its matching questions.
struct TestQuestion: Identifiable {
  enum Kind {
    case multipleChoice(options: [String], answer: Int)
    case trueFalse(shown: String, isMatch: Bool)
    case written
  }

  let id = UUID()
  let card: Card
  let kind: Kind

  /// Cards a test can ask about: those with both a term and a definition.
  static func testable(_ cards: [Card]) -> [Card] {
    cards.filter { !$0.term.isEmpty && !$0.definition.isEmpty }
  }

  /// Up to `count` questions, one per card, taking turns between the three kinds.
  static func make(from cards: [Card], count: Int = 10) -> [TestQuestion] {
    let pool = testable(cards)
    return pool.shuffled().prefix(count).enumerated().map { turn, card in
      // Other answers, for wrong options. Cards with the same answer would be right too.
      let others = pool.filter {
        $0.id != card.id && Answer.normalize($0.definition) != Answer.normalize(card.definition)
      }
      switch turn % 3 {
      case 0 where !others.isEmpty:
        let options = ([card.definition] + others.shuffled().prefix(3).map(\.definition)).shuffled()
        let answer = options.firstIndex(of: card.definition) ?? 0
        return TestQuestion(card: card, kind: .multipleChoice(options: options, answer: answer))
      case 1:
        if Bool.random(), let decoy = others.randomElement() {
          return TestQuestion(card: card, kind: .trueFalse(shown: decoy.definition, isMatch: false))
        }
        return TestQuestion(card: card, kind: .trueFalse(shown: card.definition, isMatch: true))
      default:
        return TestQuestion(card: card, kind: .written)
      }
    }
  }
}

/// Checks typed answers like `isWrittenAnswerCorrect` in packages/core/src/test.ts: case,
/// accents, punctuation and a leading article don't matter, small typos are forgiven, and any
/// of several answers separated by "/", "," or ";" counts.
enum Answer {
  static func isCorrect(_ input: String, expected: String) -> Bool {
    let guess = normalize(input)
    guard !guess.isEmpty else { return false }
    return expected.split(whereSeparator: { "/,;".contains($0) })
      .map { normalize(String($0)) }
      .filter { !$0.isEmpty }
      .contains { target in
        let budget = min(3, max(1, Int(Double(target.count) * 0.15)))
        return guess == target || editDistance(guess, target) <= budget
      }
  }

  static func normalize(_ input: String) -> String {
    let folded = input.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
    let cleaned = folded.replacingOccurrences(
      of: "[^\\p{L}\\p{N}\\s]", with: " ", options: .regularExpression)
    var words = cleaned.split(whereSeparator: \.isWhitespace).map(String.init)
    while words.count > 1, ["a", "an", "the"].contains(words[0]) { words.removeFirst() }
    return words.joined(separator: " ")
  }

  /// Edits (insert, delete, substitute, swap neighbors) to turn one string into the other.
  static func editDistance(_ a: String, _ b: String) -> Int {
    let a = Array(a)
    let b = Array(b)
    if a.isEmpty { return b.count }
    if b.isEmpty { return a.count }
    var d = Array(repeating: Array(repeating: 0, count: b.count + 1), count: a.count + 1)
    for i in 0...a.count { d[i][0] = i }
    for j in 0...b.count { d[0][j] = j }
    for i in 1...a.count {
      for j in 1...b.count {
        let cost = a[i - 1] == b[j - 1] ? 0 : 1
        d[i][j] = min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost)
        if i > 1, j > 1, a[i - 1] == b[j - 2], a[i - 2] == b[j - 1] {
          d[i][j] = min(d[i][j], d[i - 2][j - 2] + 1)
        }
      }
    }
    return d[a.count][b.count]
  }
}

/// Tests a deck one question at a time with instant feedback, then shows the score and the cards
/// to review, like the test screen in monic-app.
struct TestView: View {
  let deck: Deck
  @Environment(\.dismiss) private var dismiss

  @State private var questions: [TestQuestion]
  @State private var index = 0
  /// Whether each answered question was right.
  @State private var results: [UUID: Bool] = [:]
  @State private var picked: Int?
  @State private var saidTrue: Bool?
  @State private var typed = ""
  @State private var finished = false
  /// Counts answers, to play a haptic for each.
  @State private var answered = 0
  @FocusState private var typing: Bool

  init(deck: Deck) {
    self.deck = deck
    _questions = State(initialValue: TestQuestion.make(from: deck.cards))
  }

  private var labels: CardLabels { deck.labels ?? CardLabels() }

  private var lastWasCorrect: Bool {
    guard index < questions.count else { return false }
    return results[questions[index].id] ?? false
  }

  var body: some View {
    Group {
      if questions.isEmpty {
        ContentUnavailableView(
          "Nothing to test", systemImage: "questionmark.square.dashed",
          description: Text("Cards need a term and a definition to be tested."))
      } else if finished {
        summary
      } else {
        question(questions[index])
          .id(questions[index].id)
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Color(.systemGroupedBackground))
    .navigationTitle("Test")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar(.hidden, for: .tabBar)
    .sensoryFeedback(trigger: answered) { _, _ in lastWasCorrect ? .success : .error }
  }

  // MARK: - Question

  private func question(_ question: TestQuestion) -> some View {
    let revealed = results[question.id] != nil
    return VStack(spacing: 0) {
      VStack(alignment: .leading, spacing: 6) {
        Text("Question \(index + 1) of \(questions.count)")
          .font(.footnote.weight(.semibold))
          .foregroundStyle(.secondary)
        ProgressView(value: Double(index + (revealed ? 1 : 0)), total: Double(questions.count))
          .tint(.accentColor)
      }
      .padding(.horizontal, 20)
      .padding(.top, 8)

      ScrollView {
        VStack(alignment: .leading, spacing: 20) {
          VStack(alignment: .leading, spacing: 8) {
            Text(instruction(for: question.kind))
              .font(.caption.weight(.heavy))
              .tracking(1.2)
              .textCase(.uppercase)
              .foregroundStyle(.secondary)
            MathText(
              text: question.card.term, isLatex: labels.term.isLatexLabel, style: .title,
              weight: .bold)
          }
          .multilineTextAlignment(.leading)
          answerArea(question, revealed: revealed)
          if let correct = results[question.id] {
            Feedback(
              correct: correct, answer: question.card.definition,
              isLatex: labels.definition.isLatexLabel)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(20)
      }
      .scrollDismissesKeyboard(.interactively)

      if revealed {
        Button(action: next) {
          Text(index == questions.count - 1 ? "See Results" : "Continue")
            .font(.body.weight(.semibold))
            .frame(maxWidth: .infinity)
        }
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .padding(20)
      }
    }
  }

  private func instruction(for kind: TestQuestion.Kind) -> String {
    switch kind {
    case .multipleChoice: "Choose the definition"
    case .trueFalse: "True or false?"
    case .written: "Type the definition"
    }
  }

  @ViewBuilder
  private func answerArea(_ question: TestQuestion, revealed: Bool) -> some View {
    switch question.kind {
    case .multipleChoice(let options, let answer):
      VStack(spacing: 10) {
        ForEach(options.indices, id: \.self) { option in
          Button {
            picked = option
            grade(question, correct: option == answer)
          } label: {
            OptionRow(
              text: options[option],
              isLatex: labels.definition.isLatexLabel,
              state: !revealed
                ? .idle
                : option == answer ? .correct : option == picked ? .wrong : .dimmed)
          }
          .buttonStyle(.plain)
          .disabled(revealed)
        }
      }

    case .trueFalse(let shown, let isMatch):
      VStack(alignment: .leading, spacing: 14) {
        MathText(text: shown, isLatex: labels.definition.isLatexLabel, style: .title3)
          .multilineTextAlignment(.leading)
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(16)
          .background(
            Color(.secondarySystemGroupedBackground),
            in: .rect(cornerRadius: 14, style: .continuous))
        HStack(spacing: 10) {
          ForEach([true, false], id: \.self) { choice in
            Button {
              saidTrue = choice
              grade(question, correct: choice == isMatch)
            } label: {
              OptionRow(
                text: choice ? "True" : "False",
                state: !revealed
                  ? .idle
                  : choice == isMatch ? .correct : choice == saidTrue ? .wrong : .dimmed,
                centered: true)
            }
            .buttonStyle(.plain)
            .disabled(revealed)
          }
        }
      }

    case .written:
      VStack(spacing: 10) {
        TextField("Your answer", text: $typed)
          .font(.title3)
          .padding(16)
          .background(
            Color(.secondarySystemGroupedBackground),
            in: .rect(cornerRadius: 14, style: .continuous))
          .focused($typing)
          .submitLabel(.done)
          .onSubmit { check(question) }
          .disabled(revealed)
        if !revealed {
          Button("Check") { check(question) }
            .buttonStyle(.bordered)
            .controlSize(.large)
            .frame(maxWidth: .infinity, alignment: .trailing)
            .disabled(typed.trimmingCharacters(in: .whitespaces).isEmpty)
        }
      }
      .onAppear { typing = true }
    }
  }

  private func check(_ question: TestQuestion) {
    guard results[question.id] == nil, !typed.trimmingCharacters(in: .whitespaces).isEmpty
    else { return }
    grade(question, correct: Answer.isCorrect(typed, expected: question.card.definition))
  }

  private func grade(_ question: TestQuestion, correct: Bool) {
    guard results[question.id] == nil else { return }
    typing = false
    results[question.id] = correct
    answered += 1
  }

  private func next() {
    picked = nil
    saidTrue = nil
    typed = ""
    if index == questions.count - 1 {
      finished = true
    } else {
      index += 1
    }
  }

  private func start(with cards: [Card]) {
    questions = TestQuestion.make(from: cards, count: min(10, cards.count))
    index = 0
    results = [:]
    finished = false
  }

  // MARK: - Results

  private var summary: some View {
    let correct = results.values.filter { $0 }.count
    let fraction = Double(correct) / Double(max(questions.count, 1))
    let missed = questions.filter { results[$0.id] == false }.map(\.card)
    return ScrollView {
      VStack(spacing: 20) {
        ZStack {
          Circle().stroke(Color.primary.opacity(0.08), lineWidth: 12)
          Circle()
            .trim(from: 0, to: fraction)
            .stroke(Color.accentColor, style: StrokeStyle(lineWidth: 12, lineCap: .round))
            .rotationEffect(.degrees(-90))
          Text("\(Int((fraction * 100).rounded()))%")
            .font(.largeTitle.bold())
        }
        .frame(width: 140, height: 140)
        .padding(.top, 12)
        .accessibilityElement(children: .combine)

        Text(missed.isEmpty ? "Perfect score!" : "\(correct) of \(questions.count) correct")
          .font(.title3.bold())

        if !missed.isEmpty {
          VStack(alignment: .leading, spacing: 10) {
            Text("To review")
              .font(.caption.weight(.heavy))
              .tracking(1.2)
              .textCase(.uppercase)
              .foregroundStyle(.secondary)
            ForEach(missed) { card in
              VStack(alignment: .leading, spacing: 4) {
                MathText(
                  text: card.term, isLatex: labels.term.isLatexLabel, style: .headline)
                MathText(
                  text: card.definition, isLatex: labels.definition.isLatexLabel,
                  style: .subheadline, secondary: true)
              }
              .multilineTextAlignment(.leading)
              .frame(maxWidth: .infinity, alignment: .leading)
              .padding(16)
              .background(
                Color(.secondarySystemGroupedBackground),
                in: .rect(cornerRadius: 14, style: .continuous))
            }
          }
        }

        VStack(spacing: 10) {
          if !missed.isEmpty {
            Button {
              start(with: missed)
            } label: {
              Text("Retake Missed").font(.body.weight(.semibold)).frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
          }
          Button {
            start(with: deck.cards)
          } label: {
            Text("Retake All").font(.body.weight(.semibold)).frame(maxWidth: .infinity)
          }
          .buttonStyle(.bordered)
          Button("Done") { dismiss() }
            .padding(.top, 4)
        }
        .controlSize(.large)
      }
      .padding(20)
    }
  }
}

/// An answer choice, colored once the question is answered.
private struct OptionRow: View {
  enum Status { case idle, correct, wrong, dimmed }

  let text: String
  var isLatex = false
  let state: Status
  var centered = false

  var body: some View {
    HStack(spacing: 10) {
      MathText(text: text, isLatex: isLatex, style: .body, weight: .medium)
        .multilineTextAlignment(centered ? .center : .leading)
        .frame(maxWidth: .infinity, alignment: centered ? .center : .leading)
      if state == .correct {
        Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
      } else if state == .wrong {
        Image(systemName: "xmark.circle.fill").foregroundStyle(.red)
      }
    }
    .padding(16)
    .background(background, in: .rect(cornerRadius: 14, style: .continuous))
    .overlay {
      RoundedRectangle(cornerRadius: 14, style: .continuous)
        .strokeBorder(border, lineWidth: state == .idle || state == .dimmed ? 1 : 1.5)
    }
    .opacity(state == .dimmed ? 0.5 : 1)
    .contentShape(.rect)
  }

  private var background: Color {
    switch state {
    case .correct: .green.opacity(0.12)
    case .wrong: .red.opacity(0.12)
    case .idle, .dimmed: Color(.secondarySystemGroupedBackground)
    }
  }

  private var border: Color {
    switch state {
    case .correct: .green
    case .wrong: .red
    case .idle, .dimmed: Color.primary.opacity(0.08)
    }
  }
}

/// Right or wrong, with the definition when it was wrong.
private struct Feedback: View {
  let correct: Bool
  let answer: String
  let isLatex: Bool

  var body: some View {
    HStack(alignment: .top, spacing: 10) {
      Image(systemName: correct ? "checkmark.circle.fill" : "xmark.circle.fill")
        .font(.title3)
        .foregroundStyle(correct ? .green : .red)
      VStack(alignment: .leading, spacing: 4) {
        Text(correct ? "Correct" : "Not quite")
          .font(.headline)
        if !correct {
          MathText(text: answer, isLatex: isLatex, secondary: true)
            .multilineTextAlignment(.leading)
        }
      }
    }
    .accessibilityElement(children: .combine)
  }
}

#Preview {
  NavigationStack {
    TestView(
      deck: Deck(
        title: "Spanish",
        summary: "",
        cards: [
          Card(term: "hola", definition: "hello", mnemonic: ""),
          Card(term: "gato", definition: "cat", mnemonic: ""),
          Card(term: "perro", definition: "dog", mnemonic: ""),
        ]))
  }
}
