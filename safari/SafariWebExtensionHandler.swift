//
// Receives the pictures of the Safari extension, opens them in Sontsa and saves them.
//
// https://developer.apple.com/documentation/safariservices/messaging-between-the-app-and-javascript-in-a-safari-web-extension
// https://developer.apple.com/documentation/xcode/configuring-app-groups
// https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.files.downloads.read-write
// https://developer.apple.com/documentation/appkit/nsworkspace/open(_:withapplicationat:configuration:completionhandler:)
//

import AppKit
import SafariServices

/// Reason why a message was refused.
enum MessageError: Error {
  case wrongMessage
  case missingPart
  case missingFolder
}

@objc(SafariWebExtensionHandler)
final class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
  /// Group of the app and the extension, whose container has the pictures.
  private static let group = "54K55SFZ83.dev.sontsa.desktop"

  /// Name of the directory with the pictures. The app deletes the files in a directory with this name.
  private static let directoryName = "sontsa-browser-pictures"

  /// Age in seconds after which an unfinished picture is deleted.
  private static let maxAge: TimeInterval = 60 * 60

  /// Answers one message of the extension.
  ///
  /// - "add" adds the next part of a picture
  /// - "open" opens a complete picture in the app
  /// - "save" moves a complete picture to the downloads folder
  func beginRequest(with context: NSExtensionContext) {
    let item = context.inputItems.first as? NSExtensionItem
    let message = item?.userInfo?[SFExtensionMessageKey] as? [String: Any] ?? [:]
    do {
      let picture = try Self.pictureURL(id: message["id"] as? String)
      switch message["type"] as? String {
      case "add":
        try Self.addPart(message, to: picture)
        complete(context, isSuccessful: true)
      case "open":
        try open(picture, for: context)
      case "save":
        try Self.save(picture, name: message["name"] as? String)
        complete(context, isSuccessful: true)
      default:
        throw MessageError.wrongMessage
      }
    } catch {
      NSLog("Failed to receive a picture: \(error)")
      complete(context, isSuccessful: false)
    }
  }

  private func complete(_ context: NSExtensionContext, isSuccessful: Bool) {
    let response = NSExtensionItem()
    let answer = isSuccessful ? ["Ok": "done"] : ["Err": "failed"]
    response.userInfo = [SFExtensionMessageKey: answer]
    context.completeRequest(returningItems: [response])
  }

  /// Returns the address of a picture in the container of the group. The identifier has to be a UUID.
  private static func pictureURL(id: String?) throws -> URL {
    guard let id, let uuid = UUID(uuidString: id) else {
      throw MessageError.wrongMessage
    }
    let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group)
    guard let container else {
      throw MessageError.missingFolder
    }
    return container.appendingPathComponent(directoryName, isDirectory: true)
      .appendingPathComponent("\(uuid.uuidString).png")
  }

  /// Adds a part to a picture.
  ///
  /// - the first part: deletes old pictures and creates the file
  /// - another part: checks that the previous parts are complete
  private static func addPart(_ message: [String: Any], to picture: URL) throws {
    guard
      let offset = (message["offset"] as? NSNumber)?.uint64Value,
      let text = message["data"] as? String,
      let data = Data(base64Encoded: text)
    else {
      throw MessageError.wrongMessage
    }
    if offset == 0 {
      let directory = picture.deletingLastPathComponent()
      try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
      try deleteOldPictures(in: directory)
      try data.write(to: picture, options: .withoutOverwriting)
      return
    }
    let file = try FileHandle(forWritingTo: picture)
    defer { try? file.close() }
    guard try file.seekToEnd() == offset else {
      throw MessageError.missingPart
    }
    try file.write(contentsOf: data)
  }

  /// Deletes the pictures that were not finished.
  private static func deleteOldPictures(in directory: URL) throws {
    let files = try FileManager.default.contentsOfDirectory(
      at: directory, includingPropertiesForKeys: [.contentModificationDateKey])
    for file in files {
      let values = try file.resourceValues(forKeys: [.contentModificationDateKey])
      if let date = values.contentModificationDate, -date.timeIntervalSinceNow > maxAge {
        try FileManager.default.removeItem(at: file)
      }
    }
  }

  /// Opens a picture in the app that contains this extension.
  private func open(_ picture: URL, for context: NSExtensionContext) throws {
    let app = Bundle.main.bundleURL
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
    guard app.pathExtension == "app" else {
      throw MessageError.missingFolder
    }
    NSWorkspace.shared.open(
      [picture], withApplicationAt: app, configuration: NSWorkspace.OpenConfiguration()
    ) { _, error in
      if let error {
        NSLog("Failed to open the app: \(error)")
      }
      self.complete(context, isSuccessful: error == nil)
    }
  }

  /// Moves a picture to the downloads folder.
  ///
  /// - keeps only the last part of the name, so that it cannot lead to another folder
  /// - adds a number to the name if the file already exists
  private static func save(_ picture: URL, name: String?) throws {
    let folders = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask)
    guard let folder = folders.first else {
      throw MessageError.missingFolder
    }
    let file = URL(fileURLWithPath: name ?? "").lastPathComponent
    let stem = (file as NSString).deletingPathExtension
    guard !stem.isEmpty, stem != "/", !stem.hasPrefix(".") else {
      throw MessageError.wrongMessage
    }
    var target = folder.appendingPathComponent("\(stem).png")
    var number = 2
    while FileManager.default.fileExists(atPath: target.path) {
      target = folder.appendingPathComponent("\(stem) \(number).png")
      number += 1
    }
    try FileManager.default.moveItem(at: picture, to: target)
  }
}
