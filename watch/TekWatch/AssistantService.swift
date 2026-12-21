import Foundation

struct AskRequestPayload: Encodable {
    let assistantName: String
    let text: String?
    let audioBase64: String?
    let audioMimeType: String?
    let tz: String
    let locale: String
    let length: String
}

struct AssistantActionPayload: Decodable {
    let type: String
    let value: String?
}

struct HourlyForecastPayload: Decodable {
    let time: String
    let tempC: Int
}

struct WeatherSnapshotPayload: Decodable {
    let city: String
    let tempC: Int
    let summary: String
    let condition: String
    let hourly: [HourlyForecastPayload]?
}

struct VisualPayload: Decodable {
    let kind: String?
    let tz: String?
    let city: String?
    let targetLabel: String?
    let daysLeft: Int?
    let seconds: Int?
    let minutes: Int?
    let choice: String?
    let mode: String?

    private enum CodingKeys: String, CodingKey {
        case kind, tz, city, targetLabel, daysLeft, seconds, minutes, choice, mode
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = try? c.decode(String.self, forKey: .kind)
        tz = try? c.decode(String.self, forKey: .tz)
        city = try? c.decode(String.self, forKey: .city)
        targetLabel = try? c.decode(String.self, forKey: .targetLabel)
        daysLeft = try? c.decode(Int.self, forKey: .daysLeft)
        seconds = try? c.decode(Int.self, forKey: .seconds)
        minutes = try? c.decode(Int.self, forKey: .minutes)
        choice = try? c.decode(String.self, forKey: .choice)
        mode = try? c.decode(String.self, forKey: .mode)
    }
}

struct AskResponsePayload: Decodable {
    let reply: String
    let emotion: String?
    let searched: Bool?
    let route: String?
    let action: AssistantActionPayload?
    let weather: WeatherSnapshotPayload?
    let visual: VisualPayload?
}

enum AssistantServiceError: LocalizedError {
    case invalidURL
    case badStatus(Int)
    case emptyResponse

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return "Invalid backend URL."
        case .badStatus(let code):
            return "Backend error (\(code))."
        case .emptyResponse:
            return "Empty response from backend."
        }
    }
}

final class AssistantService {
    func sendAudio(
        _ audioData: Data,
        completion: @escaping (Result<AskResponsePayload, Error>) -> Void
    ) {
        let payload = AskRequestPayload(
            assistantName: AssistantConfig.name,
            text: nil,
            audioBase64: audioData.base64EncodedString(),
            audioMimeType: "audio/mp4",
            tz: TimeZone.current.identifier,
            locale: Locale.current.identifier,
            length: AssistantConfig.responseLength
        )
        send(payload: payload, completion: completion)
    }

    func sendText(
        _ text: String,
        completion: @escaping (Result<AskResponsePayload, Error>) -> Void
    ) {
        let payload = AskRequestPayload(
            assistantName: AssistantConfig.name,
            text: text,
            audioBase64: nil,
            audioMimeType: nil,
            tz: TimeZone.current.identifier,
            locale: Locale.current.identifier,
            length: AssistantConfig.responseLength
        )
        send(payload: payload, completion: completion)
    }

    func fetchTTS(
        _ text: String,
        completion: @escaping (Result<Data, Error>) -> Void
    ) {
        let base = AssistantConfig.backendURL.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let url = URL(string: "\(base)/tts") else {
            DispatchQueue.main.async {
                completion(.failure(AssistantServiceError.invalidURL))
            }
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 20
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(Secrets.appToken, forHTTPHeaderField: "X-App-Token")

        let body = ["text": text]
        guard let encoded = try? JSONSerialization.data(withJSONObject: body) else {
            DispatchQueue.main.async {
                completion(.failure(AssistantServiceError.emptyResponse))
            }
            return
        }
        request.httpBody = encoded

        URLSession.shared.dataTask(with: request) { data, response, error in
            if let error = error {
                DispatchQueue.main.async {
                    completion(.failure(error))
                }
                return
            }

            if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
                DispatchQueue.main.async {
                    completion(.failure(AssistantServiceError.badStatus(http.statusCode)))
                }
                return
            }

            guard let data = data, !data.isEmpty else {
                DispatchQueue.main.async {
                    completion(.failure(AssistantServiceError.emptyResponse))
                }
                return
            }

            DispatchQueue.main.async {
                completion(.success(data))
            }
        }.resume()
    }

    private func send(
        payload: AskRequestPayload,
        completion: @escaping (Result<AskResponsePayload, Error>) -> Void
    ) {
        let base = AssistantConfig.backendURL.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let url = URL(string: "\(base)/ask") else {
            DispatchQueue.main.async {
                completion(.failure(AssistantServiceError.invalidURL))
            }
            return
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 30
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(Secrets.appToken, forHTTPHeaderField: "X-App-Token")

        do {
            request.httpBody = try JSONEncoder().encode(payload)
        } catch {
            DispatchQueue.main.async {
                completion(.failure(error))
            }
            return
        }

        URLSession.shared.dataTask(with: request) { data, response, error in
            if let error = error {
                DispatchQueue.main.async {
                    completion(.failure(error))
                }
                return
            }

            if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
                DispatchQueue.main.async {
                    completion(.failure(AssistantServiceError.badStatus(http.statusCode)))
                }
                return
            }

            guard let data = data else {
                DispatchQueue.main.async {
                    completion(.failure(AssistantServiceError.emptyResponse))
                }
                return
            }

            do {
                let decoded = try JSONDecoder().decode(AskResponsePayload.self, from: data)
                DispatchQueue.main.async {
                    completion(.success(decoded))
                }
            } catch {
                DispatchQueue.main.async {
                    completion(.failure(error))
                }
            }
        }.resume()
    }
}
