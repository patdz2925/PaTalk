import Combine
import SwiftUI

final class FaceViewModel: ObservableObject {
    @Published var state: FaceState = .idle
    @Published var micLevel: Double = 0.35
    @Published var amplitude: Double = 0.60
}

struct FaceView: View {
    @ObservedObject var viewModel: FaceViewModel

    @State private var isBlinking = false
    @State private var breathePhase = false
    @State private var driftX: CGFloat = 0
    @State private var driftY: CGFloat = 0
    @State private var speakWave: CGFloat = 0

    @State private var blinkTimer: Timer?
    @State private var driftTimer: Timer?
    @State private var speakTimer: Timer?

    private var spec: FaceExpression {
        FaceExpressions.spec(for: viewModel.state)
    }

    var body: some View {
        GeometryReader { geo in
            let unit = min(geo.size.width, geo.size.height)
            let currentSpec = spec

            let breatheScale = 1.0 + (breathePhase ? currentSpec.breatheAmplitude : -currentSpec.breatheAmplitude)
            let micScale: CGFloat = viewModel.state == .listening
                ? 1.0 + CGFloat(viewModel.micLevel) * currentSpec.micPulseScale
                : 1.0
            let totalScale = currentSpec.scale * breatheScale * micScale

            let speakDelta: CGFloat = viewModel.state == .speaking
                ? speakWave * CGFloat(viewModel.amplitude) * currentSpec.speechSquash
                : 0
            let speakHeightFactor = max(0.45, 1.0 + speakDelta)
            let speakWidthFactor = max(0.70, 1.0 - speakDelta * 0.45)
            let blinkFactor: CGFloat = isBlinking ? 0.06 : 1.0

            let halfSpacing = currentSpec.spacing * 0.5 * unit
            let gazeOffsetX = (currentSpec.gazeX + driftX) * unit
            let gazeOffsetY = (currentSpec.gazeY + driftY) * unit

            ZStack {
                Color.black.ignoresSafeArea()

                ZStack {
                    EyeView(
                        width: currentSpec.leftWidth * unit * speakWidthFactor,
                        height: max(2, currentSpec.leftHeight * unit * speakHeightFactor * blinkFactor),
                        tiltDeg: currentSpec.leftTiltDeg,
                        upperLid: currentSpec.leftUpperLid,
                        lowerLid: currentSpec.leftLowerLid
                    )
                    .offset(x: -halfSpacing + gazeOffsetX, y: gazeOffsetY)

                    EyeView(
                        width: currentSpec.rightWidth * unit * speakWidthFactor,
                        height: max(2, currentSpec.rightHeight * unit * speakHeightFactor * blinkFactor),
                        tiltDeg: currentSpec.rightTiltDeg,
                        upperLid: currentSpec.rightUpperLid,
                        lowerLid: currentSpec.rightLowerLid
                    )
                    .offset(x: halfSpacing + gazeOffsetX, y: gazeOffsetY)
                }
                .scaleEffect(totalScale)
                .animation(.easeInOut(duration: currentSpec.transitionDuration), value: viewModel.state)
                .animation(.easeOut(duration: 0.12), value: viewModel.micLevel)
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .onAppear {
            startBreathing()
            restartSchedulers(for: viewModel.state)
        }
        .onDisappear {
            stopSchedulers()
        }
        .onChange(of: viewModel.state) { newState in
            restartSchedulers(for: newState)
        }
    }

    private func startBreathing() {
        breathePhase = false
        withAnimation(.easeInOut(duration: 2.0).repeatForever(autoreverses: true)) {
            breathePhase = true
        }
    }

    private func restartSchedulers(for state: FaceState) {
        stopSchedulers()
        let currentSpec = FaceExpressions.spec(for: state)
        scheduleNextBlink(spec: currentSpec)
        startDriftTimer(spec: currentSpec)
        startSpeakTimer(for: state)
    }

    private func stopSchedulers() {
        blinkTimer?.invalidate()
        blinkTimer = nil
        driftTimer?.invalidate()
        driftTimer = nil
        speakTimer?.invalidate()
        speakTimer = nil
        isBlinking = false
        speakWave = 0
    }

    private func scheduleNextBlink(spec: FaceExpression) {
        guard spec.blinkEnabled else { return }
        let minDelay = max(0.5, spec.blinkIntervalMin)
        let maxDelay = max(minDelay, spec.blinkIntervalMax)
        let delay = Double.random(in: minDelay...maxDelay)

        blinkTimer = Timer.scheduledTimer(withTimeInterval: delay, repeats: false) { _ in
            withAnimation(.easeInOut(duration: FaceExpressions.blinkDuration)) {
                isBlinking = true
            }
            Timer.scheduledTimer(withTimeInterval: FaceExpressions.blinkDuration, repeats: false) { _ in
                withAnimation(.easeInOut(duration: FaceExpressions.blinkDuration)) {
                    isBlinking = false
                }
                scheduleNextBlink(spec: FaceExpressions.spec(for: viewModel.state))
            }
        }
    }

    private func startDriftTimer(spec: FaceExpression) {
        withAnimation(.easeInOut(duration: 0.35)) {
            driftX = 0
            driftY = 0
        }
        guard spec.gazeDriftPeriod > 0 else { return }

        driftTimer = Timer.scheduledTimer(withTimeInterval: spec.gazeDriftPeriod, repeats: true) { _ in
            let nextX: CGFloat
            if viewModel.state == .thinking {
                nextX = (driftX >= 0 ? -1 : 1) * spec.gazeDriftX
            } else {
                nextX = CGFloat.random(in: -spec.gazeDriftX...spec.gazeDriftX)
            }
            let nextY = CGFloat.random(in: -spec.gazeDriftY...spec.gazeDriftY)

            withAnimation(.easeInOut(duration: 0.45)) {
                driftX = nextX
                driftY = nextY
            }
        }
    }

    private func startSpeakTimer(for state: FaceState) {
        guard state == .speaking else { return }
        var step = 0
        speakTimer = Timer.scheduledTimer(withTimeInterval: 0.12, repeats: true) { _ in
            step += 1
            let nextWave: CGFloat = step.isMultiple(of: 2) ? 0.85 : -0.75
            withAnimation(.easeInOut(duration: 0.11)) {
                speakWave = nextWave
            }
        }
    }
}

private struct EyeView: View {
    let width: CGFloat
    let height: CGFloat
    let tiltDeg: Double
    let upperLid: CGFloat
    let lowerLid: CGFloat

    var body: some View {
        let clampedUpper = min(max(upperLid, 0), 1)
        let clampedLower = min(max(lowerLid, 0), 1)

        ZStack {
            Ellipse()
                .fill(Color.white)

            Ellipse()
                .fill(Color.black)
                .frame(width: width * 1.2, height: height * 1.1)
                .offset(y: -height * 1.05 * (1.0 - clampedUpper))

            Ellipse()
                .fill(Color.black)
                .frame(width: width * 1.2, height: height * 1.1)
                .offset(y: height * 1.05 * (1.0 - clampedLower))
        }
        .frame(width: width, height: height)
        .clipShape(Ellipse())
        .rotationEffect(.degrees(tiltDeg))
    }
}
