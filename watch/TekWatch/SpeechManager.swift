import AVFoundation
import Foundation

final class SpeechManager: NSObject, ObservableObject, AVSpeechSynthesizerDelegate, AVAudioPlayerDelegate {
    @Published var isSpeaking = false
    @Published var amplitude: Double = 0.0

    var onFinishSpeaking: (() -> Void)?

    private let synthesizer = AVSpeechSynthesizer()
    private let service = AssistantService()
    private var audioPlayer: AVAudioPlayer?
    private var meterTimer: Timer?
    private var activeSpeakToken = UUID()

    override init() {
        super.init()
        synthesizer.delegate = self
    }

    func speak(_ text: String) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            onFinishSpeaking?()
            return
        }

        stop()
        let token = UUID()
        activeSpeakToken = token
        isSpeaking = true
        amplitude = 0.55

        service.fetchTTS(trimmed) { [weak self] result in
            guard let self = self, self.activeSpeakToken == token else { return }

            switch result {
            case .success(let mp3Data):
                if self.playAudioData(mp3Data) {
                    return
                }
                self.speakWithSystemVoice(trimmed)
            case .failure:
                self.speakWithSystemVoice(trimmed)
            }
        }
    }

    func stop() {
        activeSpeakToken = UUID()
        meterTimer?.invalidate()
        meterTimer = nil
        audioPlayer?.stop()
        audioPlayer = nil
        if synthesizer.isSpeaking {
            synthesizer.stopSpeaking(at: .immediate)
        }
        isSpeaking = false
        amplitude = 0.0
    }

    private func playAudioData(_ data: Data) -> Bool {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [])
        try? session.setActive(true)

        do {
            let player = try AVAudioPlayer(data: data)
            player.delegate = self
            player.isMeteringEnabled = true
            player.prepareToPlay()
            guard player.play() else {
                return false
            }

            audioPlayer = player
            meterTimer?.invalidate()
            meterTimer = Timer.scheduledTimer(withTimeInterval: 0.12, repeats: true) { [weak self] _ in
                guard let self = self, let activePlayer = self.audioPlayer, activePlayer.isPlaying else {
                    return
                }
                activePlayer.updateMeters()
                let power = activePlayer.averagePower(forChannel: 0)
                let normalized = max(0.25, min(1.0, Double((power + 45.0) / 45.0)))
                DispatchQueue.main.async {
                    self.amplitude = normalized
                }
            }
            return true
        } catch {
            return false
        }
    }

    private func speakWithSystemVoice(_ text: String) {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [])
        try? session.setActive(true)

        let utterance = AVSpeechUtterance(string: text)
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate
        utterance.pitchMultiplier = 1.05

        isSpeaking = true
        amplitude = 0.65
        synthesizer.speak(utterance)
    }

    func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        DispatchQueue.main.async {
            self.meterTimer?.invalidate()
            self.meterTimer = nil
            self.audioPlayer = nil
            self.isSpeaking = false
            self.amplitude = 0.0
            self.onFinishSpeaking?()
        }
    }

    func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) {
        DispatchQueue.main.async {
            self.meterTimer?.invalidate()
            self.meterTimer = nil
            self.audioPlayer = nil
            self.isSpeaking = false
            self.amplitude = 0.0
            self.onFinishSpeaking?()
        }
    }

    func speechSynthesizer(
        _ synthesizer: AVSpeechSynthesizer,
        willSpeakRangeOfSpeechString characterRange: NSRange,
        utterance: AVSpeechUtterance
    ) {
        DispatchQueue.main.async {
            self.amplitude = Double.random(in: 0.45...0.90)
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        DispatchQueue.main.async {
            self.isSpeaking = false
            self.amplitude = 0.0
            self.onFinishSpeaking?()
        }
    }

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        DispatchQueue.main.async {
            self.isSpeaking = false
            self.amplitude = 0.0
        }
    }
}
