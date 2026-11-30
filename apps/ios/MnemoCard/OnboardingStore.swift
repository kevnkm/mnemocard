import FirebaseAuth
import FirebaseCore
import FirebaseFirestore
import Foundation
import Observation

/// Onboarding options matching `packages/core/src/constants.ts`.
enum OnboardingCatalog {
  static let requiredInterests = 3

  struct SubjectCategory: Identifiable {
    let id: String
    let label: String
    let symbol: String
    let subjects: [String]
  }

  struct InterestCategory: Identifiable {
    let id: String
    let label: String
    let emoji: String
    let items: [String]
  }

  struct MotivationOption: Identifiable {
    let id: String
    let label: String
    let symbol: String
  }

  struct DailyGoalOption: Identifiable {
    let id: String
    let label: String
    let minutes: Int
    let symbol: String
  }

  static let subjectCategories: [SubjectCategory] = [
    SubjectCategory(
      id: "languages", label: "Languages", symbol: "globe",
      subjects: ["japanese", "korean", "spanish", "french", "german", "chinese", "english"]
    ),
    SubjectCategory(
      id: "science", label: "Science", symbol: "flask",
      subjects: [
        "biology", "chemistry", "physics", "neuroscience", "computer-science", "astronomy",
      ]
    ),
    SubjectCategory(
      id: "exams", label: "Exams", symbol: "graduationcap",
      subjects: ["gre", "sat", "mcat", "ielts", "toefl", "jlpt"]
    ),
    SubjectCategory(
      id: "math", label: "Math", symbol: "function",
      subjects: ["calculus", "linear-algebra", "statistics", "discrete-math", "probability"]
    ),
    SubjectCategory(
      id: "humanities", label: "Humanities", symbol: "building.columns",
      subjects: ["history", "philosophy", "psychology", "economics", "literature"]
    ),
    SubjectCategory(
      id: "other", label: "Other", symbol: "square.grid.2x2",
      subjects: ["music-theory", "cooking", "business", "trivia", "other"]
    ),
  ]

  static let motivations: [MotivationOption] = [
    MotivationOption(id: "exam", label: "Pass an exam", symbol: "graduationcap"),
    MotivationOption(id: "career", label: "Boost my career", symbol: "briefcase"),
    MotivationOption(id: "travel", label: "For travel", symbol: "airplane"),
    MotivationOption(id: "personal", label: "Personal growth", symbol: "heart"),
    MotivationOption(id: "school", label: "School studies", symbol: "book"),
    MotivationOption(id: "brain", label: "Brain training", symbol: "brain"),
    MotivationOption(id: "culture", label: "Connect with culture", symbol: "globe"),
    MotivationOption(id: "other", label: "Other reasons", symbol: "ellipsis.message"),
  ]

  static let dailyGoals: [DailyGoalOption] = [
    DailyGoalOption(id: "5", label: "Casual", minutes: 5, symbol: "scope"),
    DailyGoalOption(id: "15", label: "Regular", minutes: 15, symbol: "flame"),
    DailyGoalOption(id: "30", label: "Serious", minutes: 30, symbol: "graduationcap"),
    DailyGoalOption(id: "60", label: "Intense", minutes: 60, symbol: "bolt"),
  ]

  static let interestCategories: [InterestCategory] = [
    InterestCategory(
      id: "gaming", label: "Gaming", emoji: "🕹️",
      items: ["RPGs", "Minecraft", "Valorant", "Nintendo", "E-Sports", "Indie Games", "PC Gaming"]
    ),
    InterestCategory(
      id: "movies", label: "TV & Movies", emoji: "🎬",
      items: [
        "Anime", "Sci-Fi", "Fantasy", "Documentaries", "Studio Ghibli", "Dramas", "Crime Shows",
      ]
    ),
    InterestCategory(
      id: "music", label: "Music", emoji: "🎶",
      items: ["Lo-Fi", "K-Pop", "J-Pop", "Rock", "Jazz", "Classical", "Hip Hop"]
    ),
    InterestCategory(
      id: "sports", label: "Sports & Fitness", emoji: "⚽",
      items: ["Soccer", "Basketball", "Running", "Tennis", "Martial Arts", "Gym", "Swimming"]
    ),
    InterestCategory(
      id: "outdoors", label: "Outdoors", emoji: "⛺",
      items: ["Hiking", "Camping", "Cycling", "Nature", "Parks", "Road Trips"]
    ),
    InterestCategory(
      id: "staying_in", label: "Staying In & Cafes", emoji: "☕",
      items: ["Cooking", "Baking", "Coffee", "Ramen", "Reading", "Board Games"]
    ),
    InterestCategory(
      id: "science_tech", label: "Science & Tech", emoji: "🚀",
      items: ["Space", "Robotics", "Dinosaurs", "Coding", "Architecture", "Puzzles"]
    ),
    InterestCategory(
      id: "other", label: "Creative & Culture", emoji: "✨",
      items: ["Drawing", "Photography", "Podcasts", "Animals", "Mythology", "Superheroes"]
    ),
  ]

  private static let acronyms: Set<String> = ["gre", "sat", "mcat", "ielts", "toefl", "jlpt"]

  static func formatSubjectLabel(_ subjectId: String) -> String {
    if acronyms.contains(subjectId.lowercased()) { return subjectId.uppercased() }
    return subjectId
      .split(separator: "-")
      .map { $0.prefix(1).uppercased() + $0.dropFirst() }
      .joined(separator: " ")
  }
}

struct OnboardingProfile: Codable, Equatable {
  var subjectIds: [String] = []
  var motivation: String = ""
  var dailyGoalMinutes: Int = 15
  var interests: [String] = []
  var onboardingCompleted: Bool = false
}

/// Persists onboarding preferences locally and syncs them to Firestore `users/{uid}` when signed in.
@MainActor
@Observable
final class OnboardingStore {
  private static let storageKey = "mnemocard.onboarding.profile"

  private(set) var profile: OnboardingProfile

  var isFirebaseConfigured: Bool { FirebaseApp.app() != nil }

  init() {
    if let data = UserDefaults.standard.data(forKey: Self.storageKey),
      let decoded = try? JSONDecoder().decode(OnboardingProfile.self, from: data)
    {
      profile = decoded
    } else {
      profile = OnboardingProfile()
    }
  }

  func complete(
    subjectIds: [String],
    motivation: String,
    dailyGoalMinutes: Int,
    interests: [String]
  ) {
    profile = OnboardingProfile(
      subjectIds: subjectIds,
      motivation: motivation,
      dailyGoalMinutes: dailyGoalMinutes,
      interests: interests,
      onboardingCompleted: true
    )
    saveLocal()
    syncToCloud()
  }

  /// Signs in (or links the current anonymous account) with Google via Firebase Auth OAuth.
  func signInWithGoogle() async throws -> Bool {
    guard isFirebaseConfigured else { return false }
    let provider = OAuthProvider(providerID: "google.com")
    let auth = Auth.auth()
    if let current = auth.currentUser, current.isAnonymous {
      do {
        _ = try await current.link(with: provider, uiDelegate: nil)
      } catch let error as NSError
        where error.code == AuthErrorCode.credentialAlreadyInUse.rawValue
        || error.code == AuthErrorCode.providerAlreadyLinked.rawValue
      {
        _ = try await auth.signIn(with: provider, uiDelegate: nil)
      }
    } else {
      _ = try await auth.signIn(with: provider, uiDelegate: nil)
    }
    if profile.onboardingCompleted {
      syncToCloud()
    }
    return true
  }

  func syncToCloud() {
    guard isFirebaseConfigured, let user = Auth.auth().currentUser, !user.isAnonymous else {
      return
    }
    let data: [String: Any] = [
      "subjectIds": profile.subjectIds,
      "motivation": profile.motivation,
      "dailyGoalMinutes": profile.dailyGoalMinutes,
      "interests": profile.interests,
      "onboardingCompleted": profile.onboardingCompleted,
    ]
    Firestore.firestore().collection("users").document(user.uid).setData(data, merge: true) {
      error in
      if let error { print("[Firestore] Saving onboarding profile failed: \(error)") }
    }
  }

  private func saveLocal() {
    if let data = try? JSONEncoder().encode(profile) {
      UserDefaults.standard.set(data, forKey: Self.storageKey)
    }
  }
}
