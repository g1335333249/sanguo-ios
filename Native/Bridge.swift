import Foundation

enum StrategyBridge {
    struct LocalInput: Decodable {
        let state: LocalState
        let units: [Officer]
        let difficulty: Int
        let seed: UInt32
    }
    struct PriorityInput: Decodable {
        let directions: [Int]
        let flags, trait: Int
        let controlled, shuffle: Bool
        let seed: UInt32
    }
    struct AttackInput: Decodable {
        let context: AttackContext
        let seed: UInt32
    }
    struct OrderInput: Decodable {
        let groups: [FactionSummary]
    }
    struct Profile: Encodable {
        let order: [Int]
        let profile: Int
        let end: UInt32
    }
    enum Failure: Error {
        case invalidRequest
    }
    static func run(action: String, payload: Any) throws -> Any {
        let data = try JSONSerialization.data(withJSONObject: payload)
        let decoder = JSONDecoder()
        let encoder = JSONEncoder()
        let result: Data
        switch action {
        case "attack":
            let request = try decoder.decode(AttackInput.self, from: data)
            result = try encoder.encode(request.context.decide(seed: request.seed))
        case "local":
            let request = try decoder.decode(LocalInput.self, from: data)
            guard !request.units.isEmpty, (1...3).contains(request.difficulty),
                  request.state.price > 0 else { throw Failure.invalidRequest }
            result = try encoder.encode(request.state.takeLocalActions(
                units: request.units, difficulty: request.difficulty, seed: request.seed))
        case "months":
            let request = try decoder.decode(OrderInput.self, from: data)
            result = try encoder.encode(turnOrder(request.groups))
        case "priority":
            let request = try decoder.decode(PriorityInput.self, from: data)
            var random = RandomState(request.seed)
            var directions = request.directions
            guard directions.sorted() == Array(0..<6) else { throw Failure.invalidRequest }
            if request.shuffle { random.shuffleDirections(&directions) }
            let profile = random.profile(governorTrait: request.trait, controlled: request.controlled, flags: request.flags)
            result = try encoder.encode(Profile(order: directions, profile: profile, end: random.seed))
        default: throw Failure.invalidRequest
        }
        return try JSONSerialization.jsonObject(with: result)
    }
}

struct GameStore {
    let folder: URL
    let keys = ["auto", "manual", "lang", "muted", "server", "rooms", "nickname"]

    func read() -> [String: String] {
        var values = [String: String]()
        for key in keys {
            values[key] = try? String(contentsOf: folder.appendingPathComponent(key), encoding: .utf8)
        }
        return values
    }

    func write(_ key: String, value: String) throws {
        guard keys.contains(key) else { throw StrategyBridge.Failure.invalidRequest }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try Data(value.utf8).write(to: folder.appendingPathComponent(key), options: .atomic)
    }
}
