import Combine
import Foundation

enum WatchVisualCard {
    case time(tzIdentifier: String?, label: String, reply: String)
    case date(reply: String)
    case weather(WeatherSnapshotPayload)
    case math(expression: String?, result: String)
    case info(title: String, icon: String, body: String, detail: String?)
    case reply(text: String, searched: Bool)
    case error(String)
}

final class AssistantCoordinator: ObservableObject {
    @Published var isRecording = false
    @Published var isThinking = false
    @Published var lastReply: String?
    @Published var didSearchWeb = false
    @Published var errorMessage: String?
    @Published var activeCard: WatchVisualCard?

    let faceViewModel = FaceViewModel()
    private let audioRecorder = AudioRecorder()
    private let speechManager = SpeechManager()
    private let service = AssistantService()
    private var cancellables = Set<AnyCancellable>()
    private var resetWorkItem: DispatchWorkItem?
    private var cardDismissWorkItem: DispatchWorkItem?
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
        cardDismissWorkItem?.cancel()
        errorMessage = nil
        activeCard = nil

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
        cardDismissWorkItem?.cancel()
        errorMessage = nil
        activeCard = nil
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
        cardDismissWorkItem?.cancel()
        speechManager.stop()
        lastReply = nil
        didSearchWeb = false
        errorMessage = nil
        activeCard = nil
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

            if let card = makeVisualCard(from: response) {
                presentCard(card, autoDismissAfter: 7.5)
            } else if AssistantConfig.isVoiceMuted {
                presentCard(.reply(text: response.reply, searched: didSearchWeb), autoDismissAfter: 7.5)
            } else {
                activeCard = nil
            }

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

    private func makeVisualCard(from response: AskResponsePayload) -> WatchVisualCard? {
        if let weather = response.weather {
            return .weather(weather)
        }

        let route = response.route ?? ""
        let kind = response.visual?.kind ?? ""

        if route == "local:time" || kind == "time" {
            let tzId = response.visual?.tz
            let cityLabel = response.visual?.city ?? formatCityLabel(from: tzId)
            return .time(tzIdentifier: tzId, label: cityLabel, reply: response.reply)
        }

        if route == "local:date" || kind == "date" {
            return .date(reply: response.reply)
        }

        if route == "local:math" || kind == "math" {
            return .math(expression: nil, result: response.reply)
        }

        if route == "local:convert" || kind == "convert" {
            return .info(title: "Convert", icon: "arrow.left.arrow.right", body: response.reply, detail: nil)
        }

        if route == "local:countdown" || kind == "countdown" {
            let title = response.visual?.targetLabel ?? "Countdown"
            let detail = response.visual?.daysLeft.map { "\($0) day\($0 == 1 ? "" : "s") left" }
            return .info(title: title, icon: "calendar.badge.clock", body: response.reply, detail: detail)
        }

        if route == "local:split" || kind == "split" {
            return .info(title: "Split Bill", icon: "creditcard", body: response.reply, detail: nil)
        }

        if route == "local:decision" || kind == "decision" {
            let detail = response.visual?.choice
            return .info(title: "Decision", icon: "dice", body: response.reply, detail: detail)
        }

        if route == "local:reminder" || kind == "reminder" {
            return .info(title: "Reminder", icon: "checklist", body: response.reply, detail: nil)
        }

        if route == "local:focus" || kind == "focus" {
            let detail = response.visual?.minutes.map { "\($0) min session" }
            return .info(title: "Focus", icon: "timer", body: response.reply, detail: detail)
        }

        if route == "local:timer" || kind == "timer" {
            let detail = response.visual?.seconds.map { "\($0)s timer" }
            return .info(title: "Timer", icon: "timer", body: response.reply, detail: detail)
        }

        return nil
    }

    private func formatCityLabel(from tzId: String?) -> String {
        guard let tzId = tzId, !tzId.isEmpty else {
            return TimeZone.current.identifier
                .split(separator: "/")
                .last
                .map { String($0).replacingOccurrences(of: "_", with: " ") } ?? "Local"
        }
        return tzId
            .split(separator: "/")
            .last
            .map { String($0).replacingOccurrences(of: "_", with: " ") } ?? tzId
    }

    private func presentCard(_ card: WatchVisualCard, autoDismissAfter seconds: TimeInterval) {
        cardDismissWorkItem?.cancel()
        activeCard = card

        let work = DispatchWorkItem { [weak self] in
            self?.activeCard = nil
        }
        cardDismissWorkItem = work
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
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
        presentCard(.error(message), autoDismissAfter: 4.0)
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
