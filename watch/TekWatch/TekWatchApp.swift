import SwiftUI

enum AssistantConfig {
    static let name = "PaTalk"
    static let defaultBackendURL = "https://tek-assistant-worker.your-subdomain.workers.dev"

    private static let backendURLKey = "patalk_backend_url"
    private static let responseLengthKey = "patalk_response_length"
    private static let voiceMutedKey = "patalk_voice_muted"

    static var backendURL: String {
        UserDefaults.standard.string(forKey: backendURLKey) ?? defaultBackendURL
    }

    static var responseLength: String {
        get {
            UserDefaults.standard.string(forKey: responseLengthKey) ?? "short"
        }
        set {
            let allowed: Set<String> = ["short", "normal", "detailed"]
            if allowed.contains(newValue) {
                UserDefaults.standard.set(newValue, forKey: responseLengthKey)
            }
        }
    }

    static var isVoiceMuted: Bool {
        get {
            UserDefaults.standard.bool(forKey: voiceMutedKey)
        }
        set {
            UserDefaults.standard.set(newValue, forKey: voiceMutedKey)
        }
    }
}

@main
struct TekWatchApp: App {
    @StateObject private var coordinator = AssistantCoordinator()

    var body: some Scene {
        WindowGroup {
            ContentView(coordinator: coordinator, faceViewModel: coordinator.faceViewModel)
        }
    }
}
