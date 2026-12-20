import SwiftUI

struct ContentView: View {
    @ObservedObject var coordinator: AssistantCoordinator
    @ObservedObject var faceViewModel: FaceViewModel
    @State private var dictatedText = ""

    var body: some View {
        NavigationView {
            ZStack(alignment: .bottom) {
                FaceView(viewModel: faceViewModel)
                    .contentShape(Rectangle())
                    .onTapGesture {
                        coordinator.handleTapToTalk()
                    }

                VStack(spacing: 4) {
                    if let error = coordinator.errorMessage {
                        Text(error)
                            .font(.caption2)
                            .foregroundColor(.red)
                            .multilineTextAlignment(.center)
                            .lineLimit(2)
                            .padding(.horizontal, 8)
                    } else if let reply = coordinator.lastReply {
                        ReplyBannerView(
                            reply: reply,
                            searched: coordinator.didSearchWeb,
                            onReplay: { coordinator.replayLastReply() },
                            onDismiss: { coordinator.dismissReply() }
                        )
                    }

                    HStack(spacing: 6) {
                        TextField("Dictate", text: $dictatedText)
                            .font(.caption2)
                            .onSubmit {
                                submitDictation()
                            }

                        if !dictatedText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            Button("Send") {
                                submitDictation()
                            }
                            .font(.caption2)
                            .foregroundColor(.blue)
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal, 8)

                    HStack(spacing: 8) {
                        Button {
                            coordinator.handleTapToTalk()
                        } label: {
                            Text(actionLabel)
                                .font(.caption2)
                                .foregroundColor(.white)
                                .padding(.horizontal, 10)
                                .padding(.vertical, 5)
                                .background(coordinator.isRecording ? Color.red.opacity(0.75) : Color.blue.opacity(0.55))
                                .cornerRadius(12)
                        }
                        .buttonStyle(.plain)

                        NavigationLink(destination: DebugControlsView(viewModel: faceViewModel)) {
                            Text("Debug")
                                .font(.caption2)
                                .foregroundColor(.white.opacity(0.7))
                                .padding(.horizontal, 8)
                                .padding(.vertical, 5)
                                .background(Color.white.opacity(0.12))
                                .cornerRadius(12)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.bottom, 6)
            }
            .navigationTitle(AssistantConfig.name)
        }
    }

    private func submitDictation() {
        let query = dictatedText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return }
        dictatedText = ""
        coordinator.sendDictatedText(query)
    }

    private var actionLabel: String {
        if coordinator.isRecording {
            return "Stop"
        }
        if coordinator.isThinking {
            return "Thinking..."
        }
        if faceViewModel.state == .speaking {
            return "Speaking"
        }
        return "Tap to Talk"
    }
}

private struct ReplyBannerView: View {
    let reply: String
    let searched: Bool
    let onReplay: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ScrollView {
                Text(reply)
                    .font(.caption2)
                    .foregroundColor(.white)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(maxHeight: 68)

            HStack {
                if searched {
                    Text("Web")
                        .font(.system(size: 9, weight: .semibold))
                        .foregroundColor(.blue)
                }
                Spacer()
                Button("Speak", action: onReplay)
                    .font(.caption2)
                    .foregroundColor(.blue)
                    .buttonStyle(.plain)
                Button("Clear", action: onDismiss)
                    .font(.caption2)
                    .foregroundColor(.gray)
                    .buttonStyle(.plain)
            }
        }
        .padding(8)
        .background(Color.black.opacity(0.85))
        .overlay(
            RoundedRectangle(cornerRadius: 10)
                .stroke(Color.white.opacity(0.2), lineWidth: 1)
        )
        .cornerRadius(10)
        .padding(.horizontal, 6)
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
