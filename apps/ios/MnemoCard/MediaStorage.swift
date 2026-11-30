import AVFoundation
import FirebaseAuth
import FirebaseCore
import FirebaseStorage
import Foundation
import Observation
import UIKit

enum MediaStorageError: LocalizedError {
  case firebaseNotConfigured
  case signInRequired
  case invalidImage
  case fileTooLarge(maxMB: Int)
  case quotaExceeded
  case uploadFailed

  var errorDescription: String? {
    switch self {
    case .firebaseNotConfigured:
      return "Cloud storage isn't configured in this build."
    case .signInRequired:
      return "Sign in on Profile to upload images or audio."
    case .invalidImage:
      return "Couldn't read that image."
    case .fileTooLarge(let maxMB):
      return "File must be \(maxMB) MB or smaller."
    case .quotaExceeded:
      return "You've reached the 30 media file limit."
    case .uploadFailed:
      return "Upload failed. Please try again."
    }
  }
}

/// Uploads card images and audio to Firebase Storage under `users/{uid}/media/slot-{0..29}`,
/// matching `storage.rules` and the web/Android apps.
enum MediaStorage {
  static let maxImageBytes = 2 * 1024 * 1024
  static let maxAudioBytes = 3 * 1024 * 1024
  static let maxMediaSlots = 30
  private static let maxImageDimension: CGFloat = 1280
  private static let jpegQuality: CGFloat = 0.85

  private static func authenticatedUID() throws -> String {
    guard FirebaseApp.app() != nil else {
      throw MediaStorageError.firebaseNotConfigured
    }
    guard let user = Auth.auth().currentUser, !user.isAnonymous else {
      throw MediaStorageError.signInRequired
    }
    return user.uid
  }

  private static func nextFreeSlotRef(uid: String) async throws -> StorageReference {
    let folder = Storage.storage().reference(withPath: "users/\(uid)/media")
    let listing = try await folder.listAll()
    let used = Set(listing.items.map(\.name))
    for i in 0..<maxMediaSlots {
      let name = "slot-\(i)"
      if !used.contains(name) {
        return folder.child(name)
      }
    }
    throw MediaStorageError.quotaExceeded
  }

  /// Resizes large images to fit 1280px, compresses to JPEG, and uploads to Firebase Storage.
  static func uploadImage(_ rawData: Data) async throws -> String {
    let uid = try authenticatedUID()
    guard let image = UIImage(data: rawData) else {
      throw MediaStorageError.invalidImage
    }
    let payload = prepareJPEG(image) ?? rawData
    guard payload.count <= maxImageBytes else {
      throw MediaStorageError.fileTooLarge(maxMB: 2)
    }

    let ref = try await nextFreeSlotRef(uid: uid)
    let metadata = StorageMetadata()
    metadata.contentType = "image/jpeg"
    metadata.cacheControl = "public, max-age=31536000, immutable"

    do {
      _ = try await ref.putDataAsync(payload, metadata: metadata)
      return try await ref.downloadURL().absoluteString
    } catch {
      throw MediaStorageError.uploadFailed
    }
  }

  /// Uploads an audio file from disk (picked or recorded) to Firebase Storage.
  static func uploadAudio(fileURL: URL) async throws -> String {
    let uid = try authenticatedUID()
    let data = try Data(contentsOf: fileURL)
    guard data.count <= maxAudioBytes else {
      throw MediaStorageError.fileTooLarge(maxMB: 3)
    }

    let ext = fileURL.pathExtension.lowercased().isEmpty ? "m4a" : fileURL.pathExtension.lowercased()
    let mime = audioMimeType(forExtension: ext)
    let ref = try await nextFreeSlotRef(uid: uid)
    let metadata = StorageMetadata()
    metadata.contentType = mime
    metadata.cacheControl = "public, max-age=31536000, immutable"

    do {
      _ = try await ref.putDataAsync(data, metadata: metadata)
      return try await ref.downloadURL().absoluteString
    } catch {
      throw MediaStorageError.uploadFailed
    }
  }

  /// Best-effort deletes a Storage object uploaded during the current editing session.
  static func deleteIfOwned(urlString: String) async {
    guard FirebaseApp.app() != nil,
      let user = Auth.auth().currentUser, !user.isAnonymous,
      urlString.contains("firebasestorage.googleapis.com")
    else { return }
    let encodedPrefix = "users/\(user.uid)/media/".addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? ""
    guard !encodedPrefix.isEmpty, urlString.contains(encodedPrefix) else { return }
    try? await Storage.storage().reference(forURL: urlString).delete()
  }

  private static func prepareJPEG(_ image: UIImage) -> Data? {
    let size = image.size
    guard size.width > 0, size.height > 0 else { return image.jpegData(compressionQuality: jpegQuality) }
    let longest = max(size.width, size.height)
    let scale = min(1, maxImageDimension / longest)
    if scale >= 1 {
      return image.jpegData(compressionQuality: jpegQuality)
    }
    let target = CGSize(width: round(size.width * scale), height: round(size.height * scale))
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1
    let renderer = UIGraphicsImageRenderer(size: target, format: format)
    let resized = renderer.image { _ in
      image.draw(in: CGRect(origin: .zero, size: target))
    }
    return resized.jpegData(compressionQuality: jpegQuality)
  }

  private static func audioMimeType(forExtension ext: String) -> String {
    switch ext {
    case "mp3": return "audio/mpeg"
    case "wav": return "audio/wav"
    case "ogg": return "audio/ogg"
    case "webm": return "audio/webm"
    case "aac": return "audio/aac"
    case "flac": return "audio/flac"
    default: return "audio/mp4"
    }
  }
}

/// Records short AAC `.m4a` clips for audio flashcard fields.
@MainActor
@Observable
final class AudioRecorder {
  private(set) var isRecording = false
  private(set) var elapsedSeconds = 0

  private var recorder: AVAudioRecorder?
  private var outputURL: URL?
  private var timer: Timer?

  func start() async throws {
    stop(discard: true)
    let granted = await AVAudioApplication.requestRecordPermission()
    guard granted else {
      throw NSError(
        domain: "AudioRecorder", code: 1,
        userInfo: [NSLocalizedDescriptionKey: "Microphone access was denied."])
    }

    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
    try session.setActive(true)

    let url = FileManager.default.temporaryDirectory
      .appendingPathComponent("mnemocard-\(UUID().uuidString).m4a")
    let settings: [String: Any] = [
      AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
      AVSampleRateKey: 44_100,
      AVNumberOfChannelsKey: 1,
      AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue,
    ]
    let rec = try AVAudioRecorder(url: url, settings: settings)
    rec.record()
    recorder = rec
    outputURL = url
    elapsedSeconds = 0
    isRecording = true
    timer = Timer.scheduledTimer(withTimeInterval: 1, repeats: true) { [weak self] _ in
      Task { @MainActor in
        self?.elapsedSeconds += 1
      }
    }
  }

  /// Stops recording and returns the recorded temp file URL (or nil when discarded).
  @discardableResult
  func stop(discard: Bool = false) -> URL? {
    timer?.invalidate()
    timer = nil
    recorder?.stop()
    recorder = nil
    isRecording = false
    elapsedSeconds = 0
    let url = outputURL
    outputURL = nil
    if discard, let url {
      try? FileManager.default.removeItem(at: url)
      return nil
    }
    return url
  }
}
