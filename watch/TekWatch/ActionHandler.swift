import Foundation

enum ActionHandler {
    static func handle(
        _ action: AssistantActionPayload,
        coordinator: AssistantCoordinator,
        speechManager: SpeechManager,
        faceViewModel: FaceViewModel
    ) -> Bool {
        switch action.type {
        case "stop":
            speechManager.stop()
            faceViewModel.state = .idle
            return true

        case "repeat":
            coordinator.replayLastReply()
            return true

        case "clear":
            coordinator.dismissReply()
            return true

        case "mute":
            AssistantConfig.isVoiceMuted = true
            speechManager.stop()
            return false

        case "unmute":
            AssistantConfig.isVoiceMuted = false
            return false

        case "setLength":
            if let value = action.value {
                AssistantConfig.responseLength = value
            }
            return false

        default:
            return false
        }
    }
}
