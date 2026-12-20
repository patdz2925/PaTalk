import AVFoundation
import Foundation

final class AudioRecorder: NSObject, ObservableObject {
    @Published var isRecording = false
    @Published var meterLevel: Double = 0.0

    private var recorder: AVAudioRecorder?
    private var meterTimer: Timer?
    private let recordingURL: URL = FileManager.default.temporaryDirectory
        .appendingPathComponent("tek-query.m4a")

    func requestPermission(completion: @escaping (Bool) -> Void) {
        AVAudioSession.sharedInstance().requestRecordPermission { granted in
            DispatchQueue.main.async {
                completion(granted)
            }
        }
    }

    func startRecording() throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: .default, options: [])
        try session.setActive(true)

        let settings: [String: Any] = [
            AVFormatIDKey: Int(kAudioFormatMPEG4AAC),
            AVSampleRateKey: 16_000,
            AVNumberOfChannelsKey: 1,
            AVEncoderAudioQualityKey: AVAudioQuality.medium.rawValue
        ]

        let newRecorder = try AVAudioRecorder(url: recordingURL, settings: settings)
        newRecorder.isMeteringEnabled = true
        newRecorder.prepareToRecord()
        newRecorder.record()

        recorder = newRecorder
        isRecording = true

        meterTimer?.invalidate()
        meterTimer = Timer.scheduledTimer(withTimeInterval: 0.12, repeats: true) { [weak self] _ in
            guard let self = self, let activeRecorder = self.recorder, activeRecorder.isRecording else {
                return
            }
            activeRecorder.updateMeters()
            let power = activeRecorder.averagePower(forChannel: 0) // -160...0 dB
            let normalized = max(0.0, min(1.0, Double((power + 50.0) / 50.0)))
            DispatchQueue.main.async {
                self.meterLevel = normalized
            }
        }
    }

    func stopRecording() -> Data? {
        meterTimer?.invalidate()
        meterTimer = nil

        recorder?.stop()
        recorder = nil
        isRecording = false
        meterLevel = 0.0

        return try? Data(contentsOf: recordingURL)
    }
}
