import SwiftUI

/// Multi-step onboarding flow:
/// Subjects -> Motivation -> Daily Goal -> Interests -> Optional Sign In.
struct OnboardingView: View {
  let onboarding: OnboardingStore
  let account: Account?

  private enum Step: Hashable {
    case subjects, motivation, goal, interests, auth
  }

  @State private var stepIndex = 0
  @State private var subjectIds: [String]
  @State private var motivation: String
  @State private var dailyGoalMinutes: Int
  @State private var interests: [String]
  @State private var authBusy = false
  @State private var authError: String?
  @State private var includeAuthStep: Bool

  init(onboarding: OnboardingStore, account: Account?) {
    self.onboarding = onboarding
    self.account = account
    let p = onboarding.profile
    _subjectIds = State(initialValue: p.subjectIds)
    _motivation = State(initialValue: p.motivation)
    _dailyGoalMinutes = State(initialValue: p.dailyGoalMinutes)
    _interests = State(initialValue: p.interests)
    let signedIn = account != nil && account?.isAnonymous == false
    _includeAuthStep = State(initialValue: onboarding.isFirebaseConfigured && !signedIn)
  }

  private var steps: [Step] {
    includeAuthStep
      ? [.subjects, .motivation, .goal, .interests, .auth]
      : [.subjects, .motivation, .goal, .interests]
  }

  private var step: Step { steps[min(stepIndex, steps.count - 1)] }
  private var isLastStep: Bool { stepIndex == steps.count - 1 }

  private var canContinue: Bool {
    switch step {
    case .subjects: !subjectIds.isEmpty
    case .motivation: !motivation.isEmpty
    case .goal: true
    case .interests: interests.count >= OnboardingCatalog.requiredInterests
    case .auth: !authBusy
    }
  }

  var body: some View {
    VStack(spacing: 0) {
      header
      ScrollView {
        VStack(alignment: .leading, spacing: 20) {
          stepHeader
          stepBody
        }
        .padding(.horizontal, 20)
        .padding(.top, 12)
        .padding(.bottom, 28)
      }
      footer
    }
    .background(Color(.systemGroupedBackground))
  }

  // MARK: - Header

  private var header: some View {
    VStack(spacing: 12) {
      HStack {
        if stepIndex > 0 {
          Button {
            withAnimation(.easeInOut(duration: 0.2)) { stepIndex -= 1 }
          } label: {
            Image(systemName: "chevron.left")
              .font(.body.weight(.semibold))
              .frame(width: 36, height: 36)
              .background(Color.primary.opacity(0.06), in: .circle)
          }
          .buttonStyle(.plain)
          .accessibilityLabel("Back")
        } else {
          Color.clear.frame(width: 36, height: 36)
        }

        Spacer()

        Text("Step \(stepIndex + 1) of \(steps.count)")
          .font(.caption.weight(.semibold))
          .foregroundStyle(.secondary)

        Spacer()

        Button("Skip") { skipStep() }
          .font(.subheadline.weight(.medium))
          .foregroundStyle(.secondary)
          .disabled(authBusy)
      }

      HStack(spacing: 5) {
        ForEach(steps.indices, id: \.self) { i in
          Capsule()
            .fill(i <= stepIndex ? Color.accentColor : Color.primary.opacity(0.12))
            .frame(height: 4)
        }
      }
    }
    .padding(.horizontal, 16)
    .padding(.top, 10)
    .padding(.bottom, 8)
  }

  private var stepHeader: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text(stepTitle)
        .font(.title2.bold())
      Text(stepSubtitle)
        .font(.subheadline)
        .foregroundStyle(.secondary)
    }
  }

  private var stepTitle: String {
    switch step {
    case .subjects: "What do you want to learn?"
    case .motivation: "Why are you learning?"
    case .goal: "Set a daily goal"
    case .interests: "What are you into?"
    case .auth: "Save your progress"
    }
  }

  private var stepSubtitle: String {
    switch step {
    case .subjects:
      "Pick a few subjects. We’ll tailor your feed and recommendations."
    case .motivation:
      "This helps us shape your study plan."
    case .goal:
      "You can change this anytime."
    case .interests:
      "Pick at least \(OnboardingCatalog.requiredInterests). AI mnemonics will use them to make cards stick."
    case .auth:
      "Sign in with Google to sync your decks and preferences across devices — or skip for now."
    }
  }

  // MARK: - Step Bodies

  @ViewBuilder
  private var stepBody: some View {
    switch step {
    case .subjects:
      VStack(alignment: .leading, spacing: 18) {
        ForEach(OnboardingCatalog.subjectCategories) { category in
          VStack(alignment: .leading, spacing: 8) {
            Label(category.label, systemImage: category.symbol)
              .font(.caption.weight(.semibold))
              .foregroundStyle(.secondary)
            ChipFlowLayout(spacing: 8) {
              ForEach(category.subjects, id: \.self) { sub in
                let selected = subjectIds.contains(sub)
                chipButton(
                  label: OnboardingCatalog.formatSubjectLabel(sub),
                  selected: selected
                ) {
                  toggle(&subjectIds, sub)
                }
              }
            }
          }
        }
      }

    case .motivation:
      VStack(spacing: 10) {
        ForEach(OnboardingCatalog.motivations) { option in
          let selected = motivation == option.id
          optionRow(
            title: option.label,
            subtitle: nil,
            symbol: option.symbol,
            selected: selected
          ) {
            motivation = option.id
          }
        }
      }

    case .goal:
      VStack(spacing: 10) {
        ForEach(OnboardingCatalog.dailyGoals) { goal in
          let selected = dailyGoalMinutes == goal.minutes
          optionRow(
            title: goal.label,
            subtitle: "\(goal.minutes) min / day",
            symbol: goal.symbol,
            selected: selected
          ) {
            dailyGoalMinutes = goal.minutes
          }
        }
      }

    case .interests:
      VStack(alignment: .leading, spacing: 18) {
        Text("\(interests.count) / \(OnboardingCatalog.requiredInterests) selected")
          .font(.caption.weight(.semibold))
          .monospacedDigit()
          .foregroundStyle(.secondary)

        ForEach(OnboardingCatalog.interestCategories) { category in
          VStack(alignment: .leading, spacing: 8) {
            Text("\(category.emoji) \(category.label)")
              .font(.caption.weight(.semibold))
              .foregroundStyle(.secondary)
            ChipFlowLayout(spacing: 8) {
              ForEach(category.items, id: \.self) { item in
                let selected = interests.contains(item)
                chipButton(label: item, selected: selected) {
                  toggle(&interests, item)
                }
              }
            }
          }
        }
      }

    case .auth:
      VStack(spacing: 14) {
        Image(systemName: "icloud.and.arrow.up")
          .font(.system(size: 36, weight: .semibold))
          .foregroundStyle(Color.accentColor)
          .frame(width: 72, height: 72)
          .background(Color.accentColor.opacity(0.12), in: .rect(cornerRadius: 22))
          .padding(.top, 16)

        Button {
          Task { await handleGoogleSignIn() }
        } label: {
          HStack(spacing: 8) {
            if authBusy {
              ProgressView().tint(.white)
            } else {
              Image(systemName: "person.crop.circle.badge.checkmark")
            }
            Text("Continue with Google")
              .font(.body.weight(.semibold))
          }
          .frame(maxWidth: .infinity)
          .frame(height: 50)
        }
        .buttonStyle(.borderedProminent)
        .disabled(authBusy)
        .padding(.top, 8)

        Button {
          finish()
        } label: {
          Text("Continue without signing in")
            .font(.subheadline.weight(.medium))
            .frame(maxWidth: .infinity)
            .frame(height: 44)
        }
        .buttonStyle(.bordered)
        .disabled(authBusy)

        if let authError {
          Text(authError)
            .font(.caption)
            .foregroundStyle(.red)
            .multilineTextAlignment(.center)
        }
      }
      .frame(maxWidth: .infinity)
      .padding(20)
      .background(
        Color(.secondarySystemGroupedBackground), in: .rect(cornerRadius: 20, style: .continuous)
      )
    }
  }

  // MARK: - Footer

  @ViewBuilder
  private var footer: some View {
    if step != .auth {
      VStack(spacing: 0) {
        Divider()
        Button {
          next()
        } label: {
          Text(isLastStep ? "Start learning" : "Continue")
            .font(.body.weight(.semibold))
            .frame(maxWidth: .infinity)
            .frame(height: 48)
        }
        .buttonStyle(.borderedProminent)
        .disabled(!canContinue)
        .padding(.horizontal, 20)
        .padding(.vertical, 12)
      }
      .background(.bar)
    }
  }

  // MARK: - Components

  private func chipButton(label: String, selected: Bool, action: @escaping () -> Void) -> some View
  {
    Button(action: action) {
      HStack(spacing: 5) {
        if selected {
          Image(systemName: "checkmark")
            .font(.caption2.weight(.bold))
        }
        Text(label)
          .font(.subheadline.weight(selected ? .semibold : .regular))
      }
      .padding(.horizontal, 12)
      .padding(.vertical, 8)
      .foregroundStyle(selected ? Color.accentColor : Color.primary)
      .background(
        selected ? Color.accentColor.opacity(0.14) : Color(.secondarySystemGroupedBackground),
        in: Capsule()
      )
      .overlay {
        Capsule()
          .strokeBorder(selected ? Color.accentColor : Color.primary.opacity(0.1), lineWidth: 1)
      }
    }
    .buttonStyle(.plain)
  }

  private func optionRow(
    title: String,
    subtitle: String?,
    symbol: String,
    selected: Bool,
    action: @escaping () -> Void
  ) -> some View {
    Button(action: action) {
      HStack(spacing: 14) {
        Image(systemName: symbol)
          .font(.body.weight(.semibold))
          .foregroundStyle(selected ? .white : .secondary)
          .frame(width: 38, height: 38)
          .background(
            selected ? Color.accentColor : Color.primary.opacity(0.07),
            in: .rect(cornerRadius: 10, style: .continuous)
          )

        VStack(alignment: .leading, spacing: 2) {
          Text(title)
            .font(.body.weight(.medium))
            .foregroundStyle(.primary)
          if let subtitle {
            Text(subtitle)
              .font(.caption)
              .foregroundStyle(.secondary)
          }
        }

        Spacer()

        if selected {
          Image(systemName: "checkmark.circle.fill")
            .foregroundStyle(Color.accentColor)
        }
      }
      .padding(14)
      .background(
        selected ? Color.accentColor.opacity(0.1) : Color(.secondarySystemGroupedBackground),
        in: .rect(cornerRadius: 16, style: .continuous)
      )
      .overlay {
        RoundedRectangle(cornerRadius: 16, style: .continuous)
          .strokeBorder(selected ? Color.accentColor : Color.primary.opacity(0.08), lineWidth: 1.5)
      }
    }
    .buttonStyle(.plain)
  }

  // MARK: - Actions

  private func toggle(_ list: inout [String], _ item: String) {
    if let idx = list.firstIndex(of: item) {
      list.remove(at: idx)
    } else {
      list.append(item)
    }
  }

  private func next() {
    guard canContinue else { return }
    if isLastStep {
      finish()
    } else {
      withAnimation(.easeInOut(duration: 0.2)) { stepIndex += 1 }
    }
  }

  private func skipStep() {
    if isLastStep {
      finish()
    } else {
      withAnimation(.easeInOut(duration: 0.2)) { stepIndex += 1 }
    }
  }

  private func finish() {
    onboarding.complete(
      subjectIds: subjectIds,
      motivation: motivation,
      dailyGoalMinutes: dailyGoalMinutes,
      interests: interests
    )
  }

  private func handleGoogleSignIn() async {
    authBusy = true
    authError = nil
    defer { authBusy = false }
    do {
      _ = try await onboarding.signInWithGoogle()
      finish()
    } catch {
      authError = "Sign-in was cancelled or failed. You can try again or continue without signing in."
    }
  }
}

/// Wrapping flow layout for subject and interest chips.
private struct ChipFlowLayout: Layout {
  var spacing: CGFloat = 8

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let maxWidth = proposal.width ?? .infinity
    var x: CGFloat = 0
    var y: CGFloat = 0
    var rowHeight: CGFloat = 0

    for subview in subviews {
      let size = subview.sizeThatFits(.unspecified)
      if x > 0 && x + size.width > maxWidth {
        x = 0
        y += rowHeight + spacing
        rowHeight = 0
      }
      x += size.width + spacing
      rowHeight = max(rowHeight, size.height)
    }
    return CGSize(width: maxWidth.isFinite ? maxWidth : x, height: y + rowHeight)
  }

  func placeSubviews(
    in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()
  ) {
    var x = bounds.minX
    var y = bounds.minY
    var rowHeight: CGFloat = 0

    for subview in subviews {
      let size = subview.sizeThatFits(.unspecified)
      if x > bounds.minX && x + size.width > bounds.maxX {
        x = bounds.minX
        y += rowHeight + spacing
        rowHeight = 0
      }
      subview.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
      x += size.width + spacing
      rowHeight = max(rowHeight, size.height)
    }
  }
}
