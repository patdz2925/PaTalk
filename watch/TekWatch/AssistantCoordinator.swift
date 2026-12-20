import Combine
import Foundation

final class AssistantCoordinator: ObservableObject {
    @Published var isRecording = false
    @Published var isThinking = false
    @Published var lastReply: String?
    @Published var didSearchWeb = false
    @Published var errorMessage: String?

    let faceViewModel = FaceViewModel()
    private let audioRecorder = AudioRecorder()
    private let speechManager = SpeechManager()
    private let service = AssistantService()
    private var cancellables = Set<AnyCancellable>()
    private var resetWorkItem: DispatchWorkItem?
    private var previousReply: String?

    init() {
        audioRecorder.$meterLevel
            .receive(on: DispatchQueue.main)
            .sink { [weak self] level in
                self?.faceViewModel.micLevel = level
            }
            .store(in: &cancellables)

        speechManager.$amplitude
            .receive(on: DispatchQueue.main)
            .sink { [weak self] amp in
                self?.faceViewModel.amplitude = amp
            }
            .store(in: &cancellables)

        speechManager.onFinishSpeaking = { [weak self] in
            self?.showHappyThenIdle()
        }
    }

    func handleTapToTalk() {
        resetWorkItem?.cancel()
        errorMessage = nil

        if speechManager.isSpeaking {
            speechManager.stop()
            faceViewModel.state = .idle
            return
        }

        if isRecording {
            stopRecordingAndSend()
            return
        }

        guard !isThinking else { return }

        audioRecorder.requestPermission { [weak self] granted in
            guard let self = self else { return }
            guard granted else {
                self.showError("Microphone permission denied.")
                return
            }

            do {
                try self.audioRecorder.startRecording()
                self.isRecording = true
                self.faceViewModel.state = .listening
                HapticManager.playListening()
            } catch {
                self.showError("Could not start recording.")
            }
        }
    }

    func sendDictatedText(_ text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !isThinking else { return }

        resetWorkItem?.cancel()
        errorMessage = nil
        if isRecording {
            _ = audioRecorder.stopRecording()
            isRecording = false
        }
        speechManager.stop()

        isThinking = true
        faceViewModel.state = .thinking

        service.sendText(trimmed) { [weak self] result in
            guard let self = self else { return }
            self.isThinking = false
            self.handleResponse(result)
        }
    }

    func dismissReply() {
        speechManager.stop()
        lastReply = nil
        didSearchWeb = false
        errorMessage = nil
        faceViewModel.state = .idle
    }

    func replayLastReply() {
        guard let reply = lastReply ?? previousReply else { return }
        lastReply = reply
        guard !AssistantConfig.isVoiceMuted else {
            faceViewModel.state = .happy
            return
        }
        faceViewModel.state = .speaking
        speechManager.speak(reply)
    }

    private func stopRecordingAndSend() {
        isRecording = false
        guard let audioData = audioRecorder.stopRecording(), !audioData.isEmpty else {
            showError("No audio captured.")
            return
        }

        HapticManager.playStopListening()
        isThinking = true
        faceViewModel.state = .thinking

        service.sendAudio(audioData) { [weak self] result in
            guard let self = self else { return }
            self.isThinking = false
            self.handleResponse(result)
        }
    }

    private func handleResponse(_ result: Result<AskResponsePayload, Error>) {
        switch result {
        case .success(let response):
            if let action = response.action {
                let handledCompletely = ActionHandler.handle(
                    action,
                    coordinator: self,
                    speechManager: speechManager,
                    faceViewModel: faceViewModel
                )
                if handledCompletely {
                    return
                }
            }

            if let current = lastReply {
                previousReply = current
            }
            lastReply = response.reply
            didSearchWeb = response.searched ?? false

            if AssistantConfig.isVoiceMuted {
                HapticManager.playReplyReady()
                faceViewModel.state = response.emotion == "confused" ? .confused : .happy
            } else {
                HapticManager.playReplyReady()
                faceViewModel.state = response.emotion == "confused" ? .confused : .speaking
                speechManager.speak(response.reply)
            }
        case .failure(let error):
            showError(error.localizedDescription)
        }
    }

    private func showHappyThenIdle() {
        resetWorkItem?.cancel()
        faceViewModel.state = .happy

        let work = DispatchWorkItem { [weak self] in
            guard let self = self else { return }
            if !self.isRecording && !self.isThinking && !self.speechManager.isSpeaking {
                self.faceViewModel.state = .idle
            }
        }
        resetWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6, execute: work)
    }

    private func showError(_ message: String) {
        resetWorkItem?.cancel()
        errorMessage = message
        faceViewModel.state = .error
        HapticManager.playError()

        let work = DispatchWorkItem { [weak self] in
            guard let self = self else { return }
            if !self.isRecording && !self.isThinking {
                self.faceViewModel.state = .idle
            }
        }
        resetWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5, execute: work)
    }
}
