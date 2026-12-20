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
    @State private var idleUpperLid: CGFloat = 0
    @State private var idleLowerLid: CGFloat = 0
    @State private var idleScaleDelta: CGFloat = 0
    @State private var isAsleep = false

    @State private var blinkTimer: Timer?
    @State private var driftTimer: Timer?
    @State private var speakTimer: Timer?
    @State private var idleBehaviorTimer: Timer?
    @State private var sleepTimer: Timer?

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
            let totalScale = (currentSpec.scale + idleScaleDelta) * breatheScale * micScale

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
                        upperLid: max(currentSpec.leftUpperLid, idleUpperLid),
                        lowerLid: max(currentSpec.leftLowerLid, idleLowerLid)
                    )
                    .offset(x: -halfSpacing + gazeOffsetX, y: gazeOffsetY)

                    EyeView(
                        width: currentSpec.rightWidth * unit * speakWidthFactor,
                        height: max(2, currentSpec.rightHeight * unit * speakHeightFactor * blinkFactor),
                        tiltDeg: currentSpec.rightTiltDeg,
                        upperLid: max(currentSpec.rightUpperLid, idleUpperLid),
                        lowerLid: max(currentSpec.rightLowerLid, idleLowerLid)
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
        startIdleBehaviors(for: state)
    }

    private func stopSchedulers() {
        blinkTimer?.invalidate()
        blinkTimer = nil
        driftTimer?.invalidate()
        driftTimer = nil
        speakTimer?.invalidate()
        speakTimer = nil
        idleBehaviorTimer?.invalidate()
        idleBehaviorTimer = nil
        sleepTimer?.invalidate()
        sleepTimer = nil
        isBlinking = false
        speakWave = 0
        isAsleep = false
        idleUpperLid = 0
        idleLowerLid = 0
        idleScaleDelta = 0
    }

    private func startIdleBehaviors(for state: FaceState) {
        guard state == .idle else { return }

        sleepTimer = Timer.scheduledTimer(withTimeInterval: 120.0, repeats: false) { _ in
            guard viewModel.state == .idle else { return }
            idleBehaviorTimer?.invalidate()
            blinkTimer?.invalidate()
            withAnimation(.easeInOut(duration: 0.9)) {
                isAsleep = true
                idleUpperLid = 0.72
                idleLowerLid = 0.24
                idleScaleDelta = -0.05
                driftX = 0
                driftY = 0.05
            }
        }

        scheduleNextIdleBehavior()
    }

    private func scheduleNextIdleBehavior() {
        guard viewModel.state == .idle && !isAsleep else { return }
        let delay = Double.random(in: 7.0...14.0)
        idleBehaviorTimer = Timer.scheduledTimer(withTimeInterval: delay, repeats: false) { _ in
            guard viewModel.state == .idle && !isAsleep else { return }
            let roll = Double.random(in: 0...1)
            let dir: CGFloat = Bool.random() ? 1 : -1

            if roll < 0.38 {
                // Edge glance
                withAnimation(.easeInOut(duration: 0.35)) {
                    driftX = dir * 0.19
                    driftY = CGFloat.random(in: -0.03...0.03)
                }
                Timer.scheduledTimer(withTimeInterval: 1.3, repeats: false) { _ in
                    guard viewModel.state == .idle && !isAsleep else { return }
                    withAnimation(.easeInOut(duration: 0.4)) {
                        driftX = 0
                        driftY = 0
                    }
                    scheduleNextIdleBehavior()
                }
            } else if roll < 0.72 {
                // Double take
                withAnimation(.easeOut(duration: 0.18)) {
                    driftX = dir * 0.17
                    driftY = -0.02
                }
                Timer.scheduledTimer(withTimeInterval: 0.24, repeats: false) { _ in
                    guard viewModel.state == .idle && !isAsleep else { return }
                    withAnimation(.easeOut(duration: 0.15)) { driftX = 0 }
                    Timer.scheduledTimer(withTimeInterval: 0.20, repeats: false) { _ in
                        guard viewModel.state == .idle && !isAsleep else { return }
                        withAnimation(.easeOut(duration: 0.18)) {
                            driftX = dir * 0.20
                            idleScaleDelta = 0.02
                        }
                        Timer.scheduledTimer(withTimeInterval: 0.95, repeats: false) { _ in
                            guard viewModel.state == .idle && !isAsleep else { return }
                            withAnimation(.easeInOut(duration: 0.35)) {
                                driftX = 0
                                driftY = 0
                                idleScaleDelta = 0
                            }
                            scheduleNextIdleBehavior()
                        }
                    }
                }
            } else {
                // Yawn
                withAnimation(.easeInOut(duration: 0.45)) {
                    idleUpperLid = 0.44
                    idleLowerLid = 0.46
                    idleScaleDelta = 0.045
                }
                Timer.scheduledTimer(withTimeInterval: 1.25, repeats: false) { _ in
                    guard viewModel.state == .idle && !isAsleep else { return }
                    withAnimation(.easeInOut(duration: 0.35)) {
                        idleUpperLid = 0
                        idleLowerLid = 0
                        idleScaleDelta = 0
                    }
                    scheduleNextIdleBehavior()
                }
            }
        }
    }

    private func scheduleNextBlink(spec: FaceExpression) {
        guard spec.blinkEnabled && !isAsleep else { return }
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
