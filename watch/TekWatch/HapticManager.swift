import WatchKit

enum HapticManager {
    static func playListening() {
        WKInterfaceDevice.current().play(.start)
    }

    static func playStopListening() {
        WKInterfaceDevice.current().play(.click)
    }

    static func playReplyReady() {
        WKInterfaceDevice.current().play(.success)
    }

    static func playError() {
        WKInterfaceDevice.current().play(.failure)
    }

    static func playTimerDone() {
        WKInterfaceDevice.current().play(.notification)
    }
}
