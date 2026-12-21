import SwiftUI

struct ContentView: View {
    @ObservedObject var coordinator: AssistantCoordinator
    @ObservedObject var faceViewModel: FaceViewModel
    @State private var showDictateSheet = false
    @State private var dictatedText = ""

    var body: some View {
        NavigationView {
            ZStack {
                Color.black.ignoresSafeArea()

                if let card = coordinator.activeCard {
                    WatchVisualCardView(
                        card: card,
                        onSpeak: { coordinator.replayLastReply() },
                        onDismiss: { coordinator.dismissReply() }
                    )
                    .padding(.horizontal, 6)
                    .padding(.vertical, 4)
                    .transition(.opacity.combined(with: .scale(scale: 0.94)))
                } else {
                    VStack(spacing: 0) {
                        // Unobstructed character face fills the upper screen
                        FaceView(viewModel: faceViewModel)
                            .contentShape(Rectangle())
                            .onTapGesture {
                                coordinator.handleTapToTalk()
                            }
                            .frame(maxWidth: .infinity, maxHeight: .infinity)

                        // Minimal low-profile bottom controls (never overlap the eyes)
                        HStack(spacing: 8) {
                            Button {
                                coordinator.handleTapToTalk()
                            } label: {
                                HStack(spacing: 4) {
                                    Image(systemName: actionIcon)
                                        .font(.system(size: 11, weight: .semibold))
                                    Text(actionLabel)
                                        .font(.system(size: 12, weight: .semibold))
                                }
                                .foregroundColor(coordinator.isRecording ? .white : .white.opacity(0.95))
                                .padding(.horizontal, 12)
                                .padding(.vertical, 6)
                                .background(talkButtonBackground)
                                .clipShape(Capsule())
                            }
                            .buttonStyle(.plain)

                            Button {
                                showDictateSheet = true
                            } label: {
                                Image(systemName: "text.bubble")
                                    .font(.system(size: 12, weight: .medium))
                                    .foregroundColor(.white.opacity(0.85))
                                    .frame(width: 30, height: 30)
                                    .background(Color.white.opacity(0.12))
                                    .clipShape(Circle())
                            }
                            .buttonStyle(.plain)

                            NavigationLink(destination: DebugControlsView(viewModel: faceViewModel)) {
                                Image(systemName: "ellipsis")
                                    .font(.system(size: 12, weight: .medium))
                                    .foregroundColor(.white.opacity(0.7))
                                    .frame(width: 30, height: 30)
                                    .background(Color.white.opacity(0.1))
                                    .clipShape(Circle())
                            }
                            .buttonStyle(.plain)
                        }
                        .padding(.bottom, 4)
                    }
                    .transition(.opacity)
                }
            }
            .animation(.easeInOut(duration: 0.25), value: coordinator.activeCard != nil)
            .navigationBarHidden(true)
            .sheet(isPresented: $showDictateSheet) {
                DictateSheetView(text: $dictatedText) { query in
                    showDictateSheet = false
                    coordinator.sendDictatedText(query)
                }
            }
        }
    }

    private var talkButtonBackground: Color {
        if coordinator.isRecording {
            return Color.red.opacity(0.85)
        }
        if coordinator.isThinking {
            return Color.blue.opacity(0.7)
        }
        if faceViewModel.state == .speaking {
            return Color.white.opacity(0.24)
        }
        return Color.white.opacity(0.14)
    }

    private var actionIcon: String {
        if coordinator.isRecording {
            return "stop.fill"
        }
        if coordinator.isThinking {
            return "ellipsis"
        }
        if faceViewModel.state == .speaking {
            return "waveform"
        }
        return "mic.fill"
    }

    private var actionLabel: String {
        if coordinator.isRecording {
            return "Stop"
        }
        if coordinator.isThinking {
            return "Wait"
        }
        if faceViewModel.state == .speaking {
            return "Stop"
        }
        return "Talk"
    }
}

private struct DictateSheetView: View {
    @Binding var text: String
    let onSend: (String) -> Void

    var body: some View {
        VStack(spacing: 10) {
            Text("Ask PaTalk")
                .font(.caption)
                .foregroundColor(.white.opacity(0.7))

            TextField("Dictate or type...", text: $text)
                .font(.caption)
                .onSubmit {
                    submit()
                }

            Button {
                submit()
            } label: {
                Text("Send")
                    .font(.caption)
                    .fontWeight(.semibold)
                    .foregroundColor(.black)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
                    .background(Color.white)
                    .clipShape(Capsule())
            }
            .buttonStyle(.plain)
            .disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
        }
        .padding(.horizontal, 8)
    }

    private func submit() {
        let query = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return }
        text = ""
        onSend(query)
    }
}

private struct WatchVisualCardView: View {
    let card: WatchVisualCard
    let onSpeak: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            switch card {
            case .time(let tzId, let label, _):
                timeCard(tzIdentifier: tzId, city: label)
            case .date(let reply):
                dateCard(reply: reply)
            case .weather(let weather):
                weatherCard(weather)
            case .math(let expression, let result):
                mathCard(expression: expression, result: result)
            case .info(let title, let icon, let bodyText, let detail):
                infoCard(title: title, icon: icon, bodyText: bodyText, detail: detail)
            case .reply(let text, let searched):
                replyCard(text: text, searched: searched)
            case .error(let message):
                errorCard(message: message)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(Color(red: 0.08, green: 0.085, blue: 0.095))
        .overlay(
            RoundedRectangle(cornerRadius: 20, style: .continuous)
                .stroke(Color.white.opacity(0.12), lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: 20, style: .continuous))
        .contentShape(Rectangle())
        .onTapGesture {
            onDismiss()
        }
    }

    private func cardHeader(icon: String, title: String) -> some View {
        HStack(spacing: 4) {
            Image(systemName: icon)
                .font(.system(size: 10, weight: .semibold))
                .foregroundColor(.white.opacity(0.6))
            Text(title)
                .font(.system(size: 11, weight: .medium))
                .foregroundColor(.white.opacity(0.6))
            Spacer()
            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(.system(size: 9, weight: .bold))
                    .foregroundColor(.white.opacity(0.45))
                    .padding(4)
            }
            .buttonStyle(.plain)
        }
    }

    private func luminousBar(progress: Double, left: String, mid: String, right: String) -> some View {
        VStack(spacing: 3) {
            HStack {
                Text(left)
                Spacer()
                Text(mid)
                Spacer()
                Text(right)
            }
            .font(.system(size: 8, weight: .medium, design: .monospaced))
            .foregroundColor(.white.opacity(0.45))

            GeometryReader { geo in
                let clamped = min(max(progress, 0.05), 1.0)
                ZStack(alignment: .leading) {
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(Color.white.opacity(0.08))
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(
                            LinearGradient(
                                gradient: Gradient(colors: [Color.white.opacity(0.95), Color.white]),
                                startPoint: .leading,
                                endPoint: .trailing
                            )
                        )
                        .frame(width: geo.size.width * CGFloat(clamped))
                }
            }
            .frame(height: 18)
        }
    }

    private func timeCard(tzIdentifier: String?, city: String) -> some View {
        let tz = tzIdentifier.flatMap { TimeZone(identifier: $0) } ?? TimeZone.current
        let now = Date()
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = tz
        let hour = cal.component(.hour, from: now)
        let minute = cal.component(.minute, from: now)
        let dayProgress = (Double(hour) * 60.0 + Double(minute)) / 1440.0

        let formatter = DateFormatter()
        formatter.timeZone = tz
        formatter.dateFormat = "h:mm a"
        let timeString = formatter.string(from: now)

        return VStack(alignment: .leading, spacing: 8) {
            cardHeader(icon: "clock.fill", title: "Time")

            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(timeString)
                    .font(.system(size: 20, weight: .bold))
                    .foregroundColor(.white)
                    .minimumScaleFactor(0.75)
                    .lineLimit(1)
            }

            Text(city)
                .font(.system(size: 11, weight: .medium))
                .foregroundColor(.white.opacity(0.55))
                .lineLimit(1)

            luminousBar(progress: dayProgress, left: "00", mid: "12", right: "24")
        }
    }

    private func dateCard(reply: String) -> some View {
        let now = Date()
        let cal = Calendar.current
        let day = cal.component(.day, from: now)
        let range = cal.range(of: .day, in: .month, for: now)
        let totalDays = range?.count ?? 30
        let progress = Double(day) / Double(max(totalDays, 1))

        let fmt = DateFormatter()
        fmt.dateFormat = "EEE, MMM d"
        let shortDate = fmt.string(from: now)

        return VStack(alignment: .leading, spacing: 8) {
            cardHeader(icon: "calendar", title: "Date")

            Text(shortDate)
                .font(.system(size: 18, weight: .bold))
                .foregroundColor(.white)
                .minimumScaleFactor(0.75)
                .lineLimit(1)

            luminousBar(progress: progress, left: "1", mid: "15", right: "\(totalDays)")
        }
    }

    private func weatherCard(_ weather: WeatherSnapshotPayload) -> some View {
        let iconName: String
        switch weather.condition {
        case "rain":
            iconName = "cloud.rain.fill"
        case "cloudy":
            iconName = "cloud.fill"
        default:
            iconName = "sun.max.fill"
        }

        let hourly = Array((weather.hourly ?? []).prefix(4))

        return VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .center, spacing: 6) {
                Text("\(weather.tempC)°")
                    .font(.system(size: 26, weight: .bold))
                    .foregroundColor(.white)

                VStack(alignment: .leading, spacing: 1) {
                    Text(weather.city)
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundColor(.white)
                        .lineLimit(1)
                    Text(weather.summary)
                        .font(.system(size: 9))
                        .foregroundColor(.white.opacity(0.6))
                        .lineLimit(2)
                }
                Spacer(minLength: 0)
            }

            HStack {
                Spacer()
                Image(systemName: iconName)
                    .font(.system(size: 22))
                    .foregroundColor(.white.opacity(0.9))
                Spacer()
            }
            .padding(.vertical, 2)

            if !hourly.isEmpty {
                HStack(spacing: 4) {
                    ForEach(Array(hourly.enumerated()), id: \.offset) { _, point in
                        VStack(spacing: 1) {
                            Text(point.time)
                                .font(.system(size: 8, design: .monospaced))
                                .foregroundColor(.white.opacity(0.5))
                            Text("\(point.tempC)°")
                                .font(.system(size: 10, weight: .semibold))
                                .foregroundColor(.white)
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
            }
        }
    }

    private func mathCard(expression: String?, result: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            cardHeader(icon: "equal.circle.fill", title: "Math")

            Text(result)
                .font(.system(size: 24, weight: .bold))
                .foregroundColor(.white)
                .minimumScaleFactor(0.6)
                .lineLimit(2)

            if let expression = expression, !expression.isEmpty {
                Text(expression)
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundColor(.white.opacity(0.55))
                    .lineLimit(1)
            }
        }
    }

    private func infoCard(title: String, icon: String, bodyText: String, detail: String?) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            cardHeader(icon: icon, title: title)

            Text(bodyText)
                .font(.system(size: 13, weight: .semibold))
                .foregroundColor(.white)
                .lineLimit(4)
                .minimumScaleFactor(0.8)

            if let detail = detail, !detail.isEmpty {
                Text(detail)
                    .font(.system(size: 10))
                    .foregroundColor(.white.opacity(0.55))
                    .lineLimit(2)
            }
        }
    }

    private func replyCard(text: String, searched: Bool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            cardHeader(icon: searched ? "globe" : "bubble.left.fill", title: searched ? "Web" : "PaTalk")

            ScrollView {
                Text(text)
                    .font(.caption2)
                    .foregroundColor(.white)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(maxHeight: 72)

            HStack {
                Spacer()
                Button("Speak", action: onSpeak)
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundColor(.blue)
                    .buttonStyle(.plain)
            }
        }
    }

    private func errorCard(message: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            cardHeader(icon: "exclamationmark.triangle.fill", title: "Notice")

            Text(message)
                .font(.caption2)
                .foregroundColor(.red)
                .lineLimit(3)
        }
    }
}

struct DebugControlsView: View {
    @ObservedObject var viewModel: FaceViewModel

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                FaceView(viewModel: viewModel)
                    .frame(height: 88)
                    .cornerRadius(12)

                VStack(alignment: .leading, spacing: 4) {
                    Text(String(format: "Mic: %.2f", viewModel.micLevel))
                        .font(.caption2)
                    Slider(value: $viewModel.micLevel, in: 0...1, step: 0.05)
                }

                VStack(alignment: .leading, spacing: 4) {
                    Text(String(format: "Amplitude: %.2f", viewModel.amplitude))
                        .font(.caption2)
                    Slider(value: $viewModel.amplitude, in: 0...1, step: 0.05)
                }

                VStack(spacing: 6) {
                    ForEach(FaceState.allCases) { faceState in
                        Button {
                            viewModel.state = faceState
                        } label: {
                            HStack {
                                Text(faceState.label)
                                    .font(.caption)
                                Spacer()
                                if viewModel.state == faceState {
                                    Text("Active")
                                        .font(.caption2)
                                        .foregroundColor(.blue)
                                }
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 6)
                            .background(
                                viewModel.state == faceState
                                    ? Color.blue.opacity(0.25)
                                    : Color.white.opacity(0.1)
                            )
                            .cornerRadius(8)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(.horizontal, 4)
        }
        .navigationTitle("Face Debug")
    }
}
