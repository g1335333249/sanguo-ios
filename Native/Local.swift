public struct LocalState: Codable, Equatable {
    public var gold, food, population, land, support, water, horses, price: Int
    public var shop: Bool

    public init(gold: Int, food: Int, population: Int, land: Int,
                support: Int, water: Int, horses: Int, price: Int,
                shop: Bool) {
        self.gold = gold
        self.food = food
        self.population = population
        self.land = land
        self.support = support
        self.water = water
        self.horses = horses
        self.price = price
        self.shop = shop
    }
}

public struct LocalResult: Codable, Equatable {
    public let state: LocalState
    public let order, acted: [Int]
    public let finished: Bool
    public let seed: UInt32
}

extension LocalState {
    /// Entire five-command group at 0160F0. The caller has already checked
    /// that the province may act. Pre-existing action flags remain in acted.
    public func takeLocalActions(units: [Officer], difficulty: Int, seed: UInt32) -> LocalResult {
        precondition(!units.isEmpty && (1...3).contains(difficulty))
        var state = self
        var rng = RandomState(seed)
        var roster = rng.draw(100) < 30 ? sortedOfficers(units, by: \.intellect) : units
        let soldiers = roster.reduce(0) { $0 + $1.troops } & 65535
        var queue = roster.indices.dropFirst().filter { roster[$0].available }
        if roster.count == 1 || (!queue.isEmpty && roster[0].available) { queue.append(0) }
        var cursor = 0
        if !queue.isEmpty {
            let start = rng.draw(5)
            for offset in 0...difficulty {
                let actor = queue[cursor]
                let command = (start + offset) % 5
                let performed = state.attempt(command, actor: roster[actor], governor: roster[0],
                                              troops: soldiers, difficulty: difficulty, rng: &rng)
                if performed {
                    roster[actor].flags |= 1
                    cursor += 1
                    if cursor == queue.count { break }
                }
            }
        }
        return LocalResult(state: state, order: roster.map(\.id),
                           acted: roster.filter { $0.flags & 1 != 0 }.map(\.id),
                           finished: cursor == queue.count, seed: rng.seed)
    }

    private mutating func attempt(_ command: Int, actor: Officer, governor: Officer,
                                  troops: Int, difficulty: Int, rng: inout RandomState) -> Bool {
        switch command {
        case 0:
            let reserve = food * 2 / 3 - troops
            guard support < 100, reserve > 20 else { return false }
            let spend = min(100, 120 - support, reserve)
            let denominator = root(population) * (7 + difficulty)
            let charm = (governor.charm + actor.charm) / 2
            let gain = denominator == 0 ? 255 : (charm * root(100 * spend) / denominator) & 255
            support = min(100, support + gain)
            food -= spend
        case 1, 2:
            let irrigation = command == 2
            let result = civicDecision(irrigation: irrigation, level: irrigation ? water : land,
                                       gold: gold, difficulty: difficulty, intellect: actor.intellect,
                                       charm: actor.charm, seed: rng.seed)
            rng = RandomState(result.seed)
            guard result.acted else { return false }
            gold = result.gold
            if irrigation { water = result.level } else { land = result.level }
        case 3:
            guard shop, food / 5 > troops else { return false }
            let amount = min(food / 4, (30000 - gold) * price / 100)
            guard amount > 200 else { return false }
            gold += amount * 100 / price
            food -= amount
        case 4:
            guard shop, rng.draw(100) >= 60 + horses / 3, gold > 500, land > 70 else { return false }
            let amount = min(100 - horses, root(gold / 50))
            guard amount > 0 else { return false }
            horses += amount
            gold -= amount * 100
        default:
            preconditionFailure("Unknown local command")
        }
        return true
    }
}
