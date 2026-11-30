import SwiftUI

/// Shows a deck as a reel of full-height cards, like skim mode in monic-app: drag up for the
/// next card and down for the previous one, and swipe sideways or tap a side to step through a
/// card's faces (term, definition, notes). The thresholds match packages/core/src/skim.ts.
struct DeckView: View {
  let deck: Deck
  @Environment(\.dismiss) private var dismiss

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

  private static let cardGap: CGFloat = 16
  private static let advanceDistance: CGFloat = 72  // SKIM_CLASSIC_ADVANCE_PX
  private static let flickVelocity: CGFloat = 500  // SKIM_FLICK_VELOCITY_PX_S
  private static let flickMinDistance: CGFloat = 20  // SKIM_FLICK_MIN_PULL_PX
  private static let rubberBand: CGFloat = 0.2

  private var count: Int { deck.cards.count }
  private var labels: CardLabels { deck.labels ?? CardLabels() }
  private var faceIndex: Int { faceByCard[index] ?? 0 }
  private var faceCount: Int { index < count ? deck.cards[index].faces(labels).count : 0 }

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
      }
    }
    .background(Color(.systemGroupedBackground))
    .toolbar(.hidden, for: .navigationBar)
    .toolbar(.hidden, for: .tabBar)
    .sensoryFeedback(.impact(weight: .light), trigger: index)
    .sensoryFeedback(.selection, trigger: faceSteps)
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
            EndCard(count: count, onRestart: restart)
          } else {
            ReelCard(
              faces: deck.cards[slot].faces(labels),
              progress: slot == index ? faceProgress : CGFloat(faceByCard[slot] ?? 0))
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
      -pull >= Self.advanceDistance
        || (-velocity >= Self.flickVelocity && -pull >= Self.flickMinDistance)
    {
      move(by: 1)
    } else if pull > 0, pull >= Self.advanceDistance || velocity >= Self.flickVelocity {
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
    withAnimation(.easeInOut(duration: 0.25)) {
      index = 0
      offset = 0
      faceProgress = 0
      faceByCard = [:]
    }
  }
}

// MARK: - Cards

private struct ReelCard: View {
  let faces: [(label: String, text: String)]
  /// Which face shows; fractional while swiping between faces.
  let progress: CGFloat

  var body: some View {
    VStack(spacing: 0) {
      HStack {
        Spacer()
        if faces.count > 1 { dots }
      }
      .frame(height: 6)
      .padding(.horizontal, 20)
      .padding(.top, 22)

      GeometryReader { geo in
        HStack(spacing: 0) {
          ForEach(faces.indices, id: \.self) { face in
            FaceSlide(label: faces[face].label, text: faces[face].text)
              .frame(width: geo.size.width, height: geo.size.height)
              .accessibilityHidden(face != Int(progress.rounded()))
          }
        }
        .offset(x: -progress * geo.size.width)
      }
      .clipped()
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
  let label: String
  let text: String

  var body: some View {
    VStack(spacing: 14) {
      Text(label.uppercased())
        .font(.caption2.weight(.heavy))
        .tracking(2)
        .foregroundStyle(.secondary)
      MathText(text: text, isLatex: label.isLatexLabel, style: style, weight: .bold)
        .multilineTextAlignment(.center)
        .minimumScaleFactor(0.5)
    }
    .padding(.horizontal, 28)
    .padding(.vertical, 14)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .accessibilityElement(children: .combine)
  }

  /// Smaller type for longer text, like the reel cards in monic-app.
  private var style: Font.TextStyle {
    switch text.count {
    case ...40: .largeTitle
    case ...90: .title
    default: .title3
    }
  }
}

private struct EndCard: View {
  let count: Int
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
}
