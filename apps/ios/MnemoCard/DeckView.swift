import SwiftUI

/// Shows a deck as a reel of full-height cards: drag up for the
/// next card and down for the previous one, and swipe sideways or tap a side to step through a
/// card's faces (term, definition, notes). The thresholds match packages/core/src/skim.ts.
/// Rating a card schedules its next review with FSRS and moves on; swiping moves on without
/// rating, like skipping on the web.
struct DeckView: View {
  let deck: Deck
  @Environment(\.dismiss) private var dismiss
  @Environment(StudyStore.self) private var study

  /// The card on screen. `deck.cards.count` is the end card.
  @State private var index = 0
  /// The face each visited card was left on, so a card keeps its face as it slides away.
  @State private var faceByCard: [Int: Int] = [:]
  /// How far the stack is dragged vertically.
  @State private var offset: CGFloat = 0
  /// The current card's face position; fractional while swiping between faces.
  @State private var faceProgress: CGFloat = 0
  @State private var dragAxis: Axis?
  /// Counts face changes, to play a tick for each.
  @State private var faceSteps = 0
  @State private var faceAtDragStart: CGFloat = 0
  /// This session's rating for each card, by position.
  @State private var ratings: [Int: SRS.Rating] = [:]
  @State private var speaker = CardSpeaker()
  @AppStorage("autoPlayAudio") private var autoPlayAudio = false
  @AppStorage(ScrollSensitivity.storageKey) private var scrollSensitivity = ScrollSensitivity.defaultValue

  private static let cardGap: CGFloat = 16
  private static let baseAdvanceDistance: CGFloat = 72  // SKIM_CLASSIC_ADVANCE_PX
  private static let baseFlickVelocity: CGFloat = 500  // SKIM_FLICK_VELOCITY_PX_S
  private static let baseFlickMinDistance: CGFloat = 20  // SKIM_FLICK_MIN_PULL_PX
  private static let rubberBand: CGFloat = 0.2

  /// Swipe thresholds, eased or tightened by the user's scroll sensitivity.
  private var sensitivity: CGFloat { CGFloat(ScrollSensitivity.normalized(scrollSensitivity)) }
  private var advanceDistance: CGFloat { Self.baseAdvanceDistance / sensitivity }
  private var flickVelocity: CGFloat { Self.baseFlickVelocity / sensitivity }
  private var flickMinDistance: CGFloat { Self.baseFlickMinDistance / sensitivity }

  private var count: Int { deck.cards.count }
  private var labels: CardLabels { deck.labels ?? CardLabels() }
  private var faceIndex: Int { faceByCard[index] ?? 0 }
  private var currentFaces: [CardFace] { index < count ? faces(at: index) : [] }
  private var faceCount: Int { currentFaces.count }
  private var speechTaskID: String { "\(autoPlayAudio)-\(index)-\(faceIndex)" }

  private func faces(at slot: Int) -> [CardFace] {
    let card = deck.cards[slot]
    return card.faces(labels, langs: deck.langs, personalMnemonic: study.mnemonics[card.id])
  }

  var body: some View {
    VStack(spacing: 0) {
      topBar
      if count == 0 {
        ContentUnavailableView(
          "No cards", systemImage: "rectangle.stack",
          description: Text("This deck doesn't have any cards yet."))
      } else {
        GeometryReader { reel(size: $0.size) }
          .padding(.horizontal, 12)
          .padding(.bottom, 12)
        ratingBar
      }
    }
    .background(Color(.systemGroupedBackground))
    .toolbar(.hidden, for: .navigationBar)
    .toolbar(.hidden, for: .tabBar)
    .sensoryFeedback(.impact(weight: .light), trigger: index)
    .sensoryFeedback(.selection, trigger: faceSteps)
    .task(id: speechTaskID) {
      guard autoPlayAudio, index < count else {
        if !autoPlayAudio { speaker.stop() }
        return
      }
      let faces = currentFaces
      guard faceIndex < faces.count else { return }
      let face = faces[faceIndex]
      guard CardSpeech.canSpeak(face) else {
        speaker.stop()
        return
      }
      try? await Task.sleep(for: .milliseconds(120))
      guard !Task.isCancelled else { return }
      speaker.speak(face, toggle: false)
    }
    .onDisappear {
      speaker.stop()
    }
  }

  // MARK: - Layout

  private var topBar: some View {
    let position = min(index + 1, count)
    return HStack(spacing: 12) {
      Button {
        dismiss()
      } label: {
        Image(systemName: "xmark")
          .font(.body.weight(.semibold))
          .frame(width: 40, height: 40)
          .background(Color.primary.opacity(0.06), in: .circle)
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Close")

      VStack(spacing: 6) {
        HStack {
          Text("Study")
            .font(.caption.weight(.heavy))
            .tracking(1)
            .textCase(.uppercase)
            .foregroundStyle(.secondary)
          Spacer(minLength: 8)
          Text("\(position) / \(count)")
            .font(.caption.weight(.bold))
            .monospacedDigit()
            .foregroundStyle(.secondary)
        }
        ProgressView(value: Double(position), total: Double(max(count, 1)))
          .tint(.accentColor)
      }

      Button {
        autoPlayAudio.toggle()
        if !autoPlayAudio { speaker.stop() }
      } label: {
        Image(systemName: autoPlayAudio ? "speaker.wave.2.fill" : "speaker.slash")
          .font(.body.weight(.semibold))
          .foregroundStyle(autoPlayAudio ? Color.accentColor : Color.primary)
          .frame(width: 40, height: 40)
          .background(
            autoPlayAudio ? Color.accentColor.opacity(0.14) : Color.primary.opacity(0.06),
            in: .circle
          )
      }
      .buttonStyle(.plain)
      .accessibilityLabel(autoPlayAudio ? "Turn off auto-play audio" : "Turn on auto-play audio")
    }
    .padding(.horizontal, 16)
    .padding(.top, 8)
    .padding(.bottom, 12)
  }

  private func reel(size: CGSize) -> some View {
    let stride = size.height + Self.cardGap
    let visible = Array(max(0, index - 1)...min(count, index + 1))
    return ZStack {
      ForEach(visible, id: \.self) { slot in
        Group {
          if slot == count {
            EndCard(
              count: count, rated: ratings.count,
              remembered: ratings.values.filter { $0.rawValue >= SRS.Rating.good.rawValue }.count,
              onRestart: restart)
          } else {
            ReelCard(
              faces: faces(at: slot),
              progress: slot == index ? faceProgress : CGFloat(faceByCard[slot] ?? 0),
              speakingText: slot == index ? speaker.speakingText : nil,
              onSpeak: { face in
                speaker.speak(face, toggle: true)
              })
          }
        }
        .frame(width: size.width, height: size.height)
        .offset(y: CGFloat(slot - index) * stride + offset)
        .allowsHitTesting(slot == index)
      }
    }
    .frame(width: size.width, height: size.height)
    .clipped()
    .contentShape(.rect)
    .gesture(drag(width: size.width, stride: stride))
    .onTapGesture { location in
      stepFace(by: location.x < size.width / 2 ? -1 : 1)
    }
    .accessibilityElement(children: .contain)
    .accessibilityAction(named: "Next card") { move(by: 1) }
    .accessibilityAction(named: "Previous card") { move(by: -1) }
    .accessibilityAction(named: "Next side") { stepFace(by: 1) }
    .accessibilityAction(named: "Previous side") { stepFace(by: -1) }
  }

  // MARK: - Rating

  /// Again, Hard, Good and Easy, each with the wait it would give. Hidden on the end card but
  /// keeps its space, so the cards don't resize.
  private var ratingBar: some View {
    let onCard = index < count
    let cardID = onCard ? deck.cards[index].id : ""
    return HStack(spacing: 8) {
      ForEach(SRS.Rating.allCases) { rating in
        Button {
          rate(rating)
        } label: {
          VStack(spacing: 2) {
            Text(rating.title)
              .font(.subheadline.weight(.bold))
              .foregroundStyle(rating.tint)
            Text(onCard ? study.intervalLabel(cardID: cardID, rating: rating) : " ")
              .font(.caption2.weight(.semibold))
              .monospacedDigit()
              .foregroundStyle(.secondary)
          }
          .frame(maxWidth: .infinity, minHeight: 52)
          .background(
            Color(.secondarySystemGroupedBackground),
            in: .rect(cornerRadius: 16, style: .continuous)
          )
          .overlay {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
              .strokeBorder(ratings[index] == rating ? rating.tint : Color.primary.opacity(0.07))
          }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(
          onCard
            ? "\(rating.title), next review in \(study.intervalLabel(cardID: cardID, rating: rating))"
            : rating.title)
      }
    }
    .padding(.horizontal, 12)
    .padding(.bottom, 8)
    .opacity(onCard ? 1 : 0)
    .disabled(!onCard)
    .accessibilityHidden(!onCard)
  }

  private func rate(_ rating: SRS.Rating) {
    guard index < count else { return }
    study.record(deckID: deck.id, cardID: deck.cards[index].id, rating: rating)
    ratings[index] = rating
    move(by: 1)
  }

  // MARK: - Gestures

  private func drag(width: CGFloat, stride: CGFloat) -> some Gesture {
    DragGesture(minimumDistance: 10)
      .onChanged { value in
        let translation = value.translation
        if dragAxis == nil {
          let sideways = abs(translation.width) > abs(translation.height)
          dragAxis = sideways && faceCount > 1 ? .horizontal : .vertical
          faceAtDragStart = faceProgress
        }
        if dragAxis == .vertical {
          offset = pulledOffset(translation.height)
        } else {
          faceProgress = pulledFace(faceAtDragStart - translation.width / width)
        }
      }
      .onEnded { value in
        if dragAxis == .vertical {
          endVerticalDrag(value)
        } else {
          endSidewaysDrag(value, width: width)
        }
        dragAxis = nil
      }
  }

  /// Follows the finger, resisting at the first card and the end card.
  private func pulledOffset(_ translation: CGFloat) -> CGFloat {
    let atLimit = translation > 0 ? index == 0 : index == count
    return atLimit ? translation * Self.rubberBand : translation
  }

  /// Follows the finger, resisting past the first and last face.
  private func pulledFace(_ raw: CGFloat) -> CGFloat {
    let last = CGFloat(max(faceCount - 1, 0))
    if raw < 0 { return raw * 0.22 }
    if raw > last { return last + (raw - last) * 0.22 }
    return raw
  }

  private func endVerticalDrag(_ value: DragGesture.Value) {
    let pull = value.translation.height
    let velocity = value.velocity.height
    if pull < 0,
      -pull >= advanceDistance
        || (-velocity >= flickVelocity && -pull >= flickMinDistance)
    {
      move(by: 1)
    } else if pull > 0, pull >= advanceDistance || velocity >= flickVelocity {
      move(by: -1)
    } else {
      withAnimation(.easeOut(duration: 0.14)) { offset = 0 }
    }
  }

  private func endSidewaysDrag(_ value: DragGesture.Value, width: CGFloat) {
    let last = max(faceCount - 1, 0)
    let start = min(max(Int(faceAtDragStart.rounded()), 0), last)
    let distance = value.translation.width
    let velocity = value.velocity.width
    let threshold = min(44, width * 0.16)
    var target = min(max(Int(faceProgress.rounded()), 0), last)
    if ((distance < -threshold && velocity <= 220) || velocity < -380) && start < last {
      target = start + 1
    } else if ((distance > threshold && velocity >= -220) || velocity > 380) && start > 0 {
      target = start - 1
    }
    showFace(target)
  }

  // MARK: - Moving

  /// Slides to the next or previous card, or back to rest when there isn't one.
  private func move(by step: Int) {
    let target = index + step
    guard (0...count).contains(target) else {
      withAnimation(.easeOut(duration: 0.14)) { offset = 0 }
      return
    }
    speaker.stop()
    withAnimation(.easeOut(duration: 0.2)) {
      index = target
      offset = 0
      faceProgress = 0
      faceByCard[target] = 0
    }
  }

  private func stepFace(by step: Int) {
    guard faceCount > 1 else { return }
    let target = min(max(faceIndex + step, 0), faceCount - 1)
    if target != faceIndex { showFace(target) }
  }

  private func showFace(_ target: Int) {
    if target != faceIndex { faceSteps += 1 }
    faceByCard[index] = target
    withAnimation(.easeOut(duration: 0.185)) { faceProgress = CGFloat(target) }
  }

  private func restart() {
    speaker.stop()
    withAnimation(.easeInOut(duration: 0.25)) {
      index = 0
      offset = 0
      faceProgress = 0
      faceByCard = [:]
      ratings = [:]
    }
  }
}

extension SRS.Rating {
  var tint: Color {
    switch self {
    case .again: .red
    case .hard: .orange
    case .good: .green
    case .easy: .blue
    }
  }
}

// MARK: - Cards

struct ReelCard: View {
  let faces: [CardFace]
  /// Which face shows; fractional while swiping between faces.
  let progress: CGFloat
  var speakingText: String? = nil
  var onSpeak: ((CardFace) -> Void)? = nil
  var badge: String? = nil
  var deckFooter: (icon: String, title: String, onOpen: () -> Void)? = nil

  var body: some View {
    VStack(spacing: 0) {
      HStack(spacing: 8) {
        if let badge {
          Text(badge.uppercased())
            .font(.caption2.weight(.bold))
            .tracking(0.8)
            .foregroundStyle(.secondary)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(Color.primary.opacity(0.06), in: Capsule())
        }
        Spacer()
        if faces.count > 1 { dots }
      }
      .frame(minHeight: 22)
      .padding(.horizontal, 20)
      .padding(.top, 18)

      GeometryReader { geo in
        HStack(spacing: 0) {
          ForEach(faces.indices, id: \.self) { idx in
            let face = faces[idx]
            FaceSlide(
              face: face,
              isSpeaking: speakingText == face.text,
              onSpeak: { onSpeak?(face) }
            )
            .frame(width: geo.size.width, height: geo.size.height)
            .accessibilityHidden(idx != Int(progress.rounded()))
          }
        }
        .offset(x: -progress * geo.size.width)
      }
      .clipped()

      if let footer = deckFooter {
        Button(action: footer.onOpen) {
          HStack(spacing: 8) {
            Text(footer.icon)
              .font(.subheadline)
            Text(footer.title)
              .font(.subheadline.weight(.medium))
              .lineLimit(1)
            Spacer(minLength: 4)
            Image(systemName: "chevron.right")
              .font(.caption.weight(.semibold))
              .foregroundStyle(.tertiary)
          }
          .foregroundStyle(.primary)
          .padding(.horizontal, 14)
          .padding(.vertical, 10)
          .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 18)
        .padding(.top, 4)
      }
    }
    .padding(.bottom, 18)
    .background(
      Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 30, style: .continuous)
    )
    .overlay {
      RoundedRectangle(cornerRadius: 30, style: .continuous)
        .strokeBorder(Color.primary.opacity(0.07))
    }
  }

  private var dots: some View {
    let current = min(max(progress, 0), CGFloat(faces.count - 1))
    return HStack(spacing: 5) {
      ForEach(faces.indices, id: \.self) { face in
        let active = max(0, 1 - abs(current - CGFloat(face)))
        Capsule()
          .fill(Color.primary.opacity(0.16))
          .overlay { Capsule().fill(Color.accentColor).opacity(active) }
          .frame(width: 6 + active * 12, height: 6)
      }
    }
    .accessibilityHidden(true)
  }
}

private struct FaceSlide: View {
  let face: CardFace
  let isSpeaking: Bool
  let onSpeak: () -> Void

  var body: some View {
    VStack(spacing: 14) {
      Text(face.label.uppercased())
        .font(.caption2.weight(.heavy))
        .tracking(2)
        .foregroundStyle(.secondary)
      switch face.kind {
      case .image:
        if let url = URL(string: face.text) {
          AsyncImage(url: url) { phase in
            switch phase {
            case .success(let image):
              image
                .resizable()
                .scaledToFit()
                .frame(maxWidth: .infinity, maxHeight: 280)
                .clipShape(.rect(cornerRadius: 16, style: .continuous))
            case .failure:
              Image(systemName: "photo")
                .font(.largeTitle)
                .foregroundStyle(.tertiary)
            default:
              ProgressView()
                .frame(height: 120)
            }
          }
        }
      case .audio:
        Button(action: onSpeak) {
          Image(systemName: isSpeaking ? "stop.fill" : "play.fill")
            .font(.system(size: 32, weight: .bold))
            .foregroundStyle(.white)
            .frame(width: 84, height: 84)
            .background(Color.accentColor, in: .rect(cornerRadius: 24, style: .continuous))
        }
        .buttonStyle(.plain)
        .padding(.top, 4)
        .accessibilityLabel(isSpeaking ? "Stop audio" : "Play audio")
      case .text:
        MathText(text: face.text, isLatex: face.label.isLatexLabel, style: style, weight: .bold)
          .multilineTextAlignment(.center)
          .minimumScaleFactor(0.5)
        if CardSpeech.canSpeak(face) {
          Button(action: onSpeak) {
            Image(systemName: isSpeaking ? "speaker.wave.2.fill" : "speaker.wave.2")
              .font(.body.weight(.semibold))
              .foregroundStyle(isSpeaking ? Color.accentColor : Color.secondary)
              .frame(width: 44, height: 44)
              .background(
                isSpeaking ? Color.accentColor.opacity(0.14) : Color.primary.opacity(0.06),
                in: .circle
              )
          }
          .buttonStyle(.plain)
          .padding(.top, 6)
          .accessibilityLabel(isSpeaking ? "Stop speaking" : "Speak")
        }
      }
    }
    .padding(.horizontal, 28)
    .padding(.vertical, 14)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }

  /// Smaller type for longer text.
  private var style: Font.TextStyle {
    switch face.text.count {
    case ...40: .largeTitle
    case ...90: .title
    default: .title3
    }
  }
}

private struct EndCard: View {
  let count: Int
  let rated: Int
  let remembered: Int
  let onRestart: () -> Void

  var body: some View {
    VStack(spacing: 16) {
      Image(systemName: "checkmark")
        .font(.system(size: 34, weight: .bold))
        .foregroundStyle(.white)
        .frame(width: 80, height: 80)
        .background(Color.accentColor, in: .rect(cornerRadius: 26, style: .continuous))
        .accessibilityHidden(true)
      Text("That's the whole deck")
        .font(.title2.bold())
      Text(count == 1 ? "You went through 1 card." : "You went through all \(count) cards.")
        .foregroundStyle(.secondary)
      if rated > 0 {
        Text("You remembered \(remembered) of \(rated) rated. Each one's next review is scheduled.")
          .font(.subheadline)
          .foregroundStyle(.secondary)
      }
      Button("Start Over", action: onRestart)
        .buttonStyle(.borderedProminent)
        .controlSize(.large)
        .padding(.top, 4)
    }
    .multilineTextAlignment(.center)
    .padding(28)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(
      Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 30, style: .continuous)
    )
    .overlay {
      RoundedRectangle(cornerRadius: 30, style: .continuous)
        .strokeBorder(Color.primary.opacity(0.07))
    }
  }
}

#Preview {
  NavigationStack {
    DeckView(
      deck: Deck(
        title: "Spanish basics",
        summary: "",
        cards: [
          Card(term: "hola", definition: "hello", mnemonic: "Say 'hola' like waving 'hello'."),
          Card(term: "gato", definition: "cat", mnemonic: ""),
        ]))
  }
  .environment(StudyStore())
}
