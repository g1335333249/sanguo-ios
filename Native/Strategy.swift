/// The original game advances one shared generator. Bounds 0 and 1 consume nothing.
public struct RandomState {
    public private(set) var seed: UInt32
    public init(_ seed: UInt32) { self.seed = seed }

    public mutating func draw(_ bound: Int) -> Int {
        guard bound > 1 else { return 0 }
        seed = seed &* 1103515245 &+ 12345
        return Int((seed >> 16) & 32767) % bound
    }

    /// Call only at the game's shuffle points, never on every neighbor lookup.
    public mutating func shuffleDirections(_ slots: inout [Int]) {
        precondition(slots.sorted() == Array(0..<6))
        for _ in 0..<3 {
            let first = draw(6)
            let second = draw(6)
            slots.swapAt(first, second)
        }
    }

    public mutating func profile(governorTrait: Int, controlled: Bool, flags: Int) -> Int {
        let policy = flags & 3
        if controlled && policy != 0 { return policy - 1 }
        return governorTrait < 80 ? 0 : 1 + draw(2)
    }
}

/// Officer IDs and raw status fields refer to the supplied Chinese cartridge.
public struct Officer: Codable {
    public var id, troops, arms, training, loyalty: Int
    public var intellect, charm, might, flags, condition, contact, trait0, trait2: Int

    public init(id: Int, troops: Int, arms: Int, training: Int,
                loyalty: Int, intellect: Int, charm: Int, might: Int,
                flags: Int, condition: Int, contact: Int, trait0: Int,
                trait2: Int) {
        self.id = id
        self.troops = troops
        self.arms = arms
        self.training = training
        self.loyalty = loyalty
        self.intellect = intellect
        self.charm = charm
        self.might = might
        self.flags = flags
        self.condition = condition
        self.contact = contact
        self.trait0 = trait0
        self.trait2 = trait2
    }

    public var available: Bool { flags & 1 == 0 && condition & 15 == 0 }
    var quality: Int {
        let equipment = troops == 0 ? 100 : min(100, arms / troops)
        return (equipment + training) / 10
    }
}

public struct Neighbor: Codable {
    public var no, faction, food, relation: Int
    public var busy, pact: Bool
    public var officers: [Officer]

    public init(no: Int, faction: Int, food: Int, relation: Int,
                busy: Bool, pact: Bool, officers: [Officer]) {
        self.no = no
        self.faction = faction
        self.food = food
        self.relation = relation
        self.busy = busy
        self.pact = pact
        self.officers = officers
    }

    var troops: Int { officers.reduce(0) { $0 + $1.troops } & 65535 }

    /// Original 01357E. The first officer is the governor. Order matters for
    /// the saturating subtraction when evaluating unreliable reinforcements.
    public func defense(against attacker: Int) -> Int {
        guard let governor = officers.first else { return 0 }
        var score = governor.troops * 13 / 10
        for officer in officers.dropFirst() {
            let compromised = officer.flags & 2 != 0 && officer.contact == attacker
            if officer.condition & 112 != 0 || compromised || officer.loyalty + officer.trait0 < 105 {
                score = max(0, score - officer.troops * 2 / 3)
            } else {
                score = (score + officer.troops * 12 / 10) & 65535
            }
        }
        return score
    }
}

public struct AttackContext: Codable {
    public var no, faction, food, gold, flags, planned, ruler, trait1, trait2: Int
    public var joint, jointOwner: Int
    public var jointReady: Bool
    public var directions, slots: [Int]
    public var officers: [Officer]
    public var neighbors: [Neighbor]

    public init(no: Int, faction: Int, food: Int, gold: Int,
                flags: Int, planned: Int, ruler: Int, trait1: Int,
                trait2: Int, joint: Int, jointOwner: Int, jointReady: Bool,
                directions: [Int], slots: [Int], officers: [Officer], neighbors: [Neighbor]) {
        self.no = no
        self.faction = faction
        self.food = food
        self.gold = gold
        self.flags = flags
        self.planned = planned
        self.ruler = ruler
        self.trait1 = trait1
        self.trait2 = trait2
        self.joint = joint
        self.jointOwner = jointOwner
        self.jointReady = jointReady
        self.directions = directions
        self.slots = slots
        self.officers = officers
        self.neighbors = neighbors
    }
}

public struct AttackDecision: Codable, Equatable {
    public var launch = false
    public var target = 0
    public var chosen = [Int]()
    public var troops = 0
    public var gold = 0
    public var food = 0
    public var planned: Int
    public var order: [Int]
    public var seed: UInt32
}

public enum SituationError: Error {
    case invalidRegion, invalidPlan, ongoingBattle
}

/// Original 008B40 exchanges each better entry immediately. A stable sort
/// would produce a different deployment order in some ties.
func sortedOfficers(_ officers: [Officer], by key: KeyPath<Officer, Int>) -> [Officer] {
    var units = officers
    if units.count > 2 {
        for i in 1..<(units.count - 1) {
            for j in (i + 1)..<units.count where units[j][keyPath: key] > units[i][keyPath: key] {
                units.swapAt(i, j)
            }
        }
    }
    return units
}

extension AttackContext {
    /// Original 0171AC. The first underfed neighbor overrides the best score so far.
    private func candidate() -> Neighbor? {
        if flags & 4 != 0 && flags & 3 != 2 { return nil }
        var best: Neighbor?
        var minimum = 200
        for slot in directions {
            guard let enemy = neighbors.first(where: { $0.no == slots[slot] }),
                  enemy.faction != faction, !enemy.busy else { continue }
            if enemy.troops / 2 > enemy.food { return enemy }
            let score = enemy.defense(against: faction)
            if score < minimum {
                best = enemy
                minimum = score
            }
        }
        return best
    }

    /// Entry 015F62. Returns immediately before dispatch at 017766 or fallback
    /// at 015FA4. The caller persists seed, order and planned even on failure.
    public func decide(seed: UInt32) throws -> AttackDecision {
        guard !officers.isEmpty, slots.count == 6, directions.sorted() == Array(0..<6),
              neighbors.allSatisfy({ !$0.officers.isEmpty }) else {
            throw SituationError.invalidRegion
        }
        var rng = RandomState(seed)
        var plan = AttackDecision(planned: planned, order: officers.map(\.id), seed: seed)
        let total = officers.reduce(0) { $0 + $1.troops } & 65535
        guard food / 3 > total else { return plan }

        let enemy: Neighbor
        if planned != 0 {
            guard let previous = neighbors.first(where: { $0.no == planned && $0.faction != faction }) else {
                throw SituationError.invalidPlan
            }
            guard !previous.busy else { throw SituationError.ongoingBattle }
            enemy = previous
        } else {
            let willingness = trait2 < 60 ? trait2 / 3 + 2 : trait2
            let willing = rng.draw(100) < willingness
            plan.seed = rng.seed
            guard willing, let selected = candidate() else { return plan }
            var veto = (100 - selected.relation) / 2
            if selected.pact {
                if flags & 4 != 0 {
                    plan.target = selected.no
                    return plan
                }
                veto += trait1 / 5 + 5
            }
            let rejected = rng.draw(100) < veto
            plan.seed = rng.seed
            guard !rejected else { return plan }
            enemy = selected
        }
        plan.target = enemy.no

        let units = sortedOfficers(officers, by: \.troops)
        plan.order = units.map(\.id)
        let includeGovernor = rng.draw(100) >= 80
        plan.seed = rng.seed
        var leader: Officer?
        let enemyTroops = enemy.troops
        for (i, unit) in units.enumerated() {
            guard i != 0 || includeGovernor, unit.available,
                  unit.troops >= (i == 0 ? 80 : 15),
                  unit.id == ruler || unit.loyalty >= 75 else { continue }
            if leader == nil { leader = unit }
            plan.chosen.append(unit.id)
            plan.troops += unit.troops
            if plan.chosen.count == 5 || plan.troops > total * 2 / 3 || plan.troops / 3 > enemyTroops {
                break
            }
        }
        guard let commander = leader else { return plan }

        let defense = min(450, enemy.defense(against: faction)) * (85 + enemy.officers[0].quality) / 100
        var offense = plan.troops * (50 + commander.quality) / 100
        if commander.id == ruler { offense = offense * 70 / 100 }
        offense += max(0, total - 500) / 2
        var coordinated = false
        if joint == enemy.no && jointOwner == enemy.faction {
            coordinated = jointReady || rng.draw(100) < 70
            plan.seed = rng.seed
            if coordinated { offense *= 2 }
        }
        if defense > offense && defense / 2 < enemy.food {
            if defense / 3 < offense && units.count > 2 { plan.planned = enemy.no }
            return plan
        }

        plan.launch = true
        plan.gold = min(gold / 5, max(300, 4 * plan.troops))
        plan.food = plan.troops * 5 / (coordinated ? 2 : 4) + rng.draw(plan.troops / 2)
        plan.seed = rng.seed
        return plan
    }
}

public struct CivicDecision: Codable, Equatable {
    public let seed: UInt32
    public let level, gold: Int
    public let acted: Bool
}

/// Original 003E12 uses a signed word after incrementing the input.
func root(_ n: Int) -> Int {
    var remainder = Int32(Int16(truncatingIfNeeded: n + 1))
    var partial: Int32 = 0
    for _ in 0..<8 {
        remainder <<= 2
        partial = partial * 2 + 1
        let trial = partial << 16
        if remainder > trial {
            remainder -= trial
            partial += 1
        } else {
            partial -= 1
        }
    }
    return Int(partial / 2)
}

public func civicDecision(irrigation: Bool, level: Int, gold: Int, difficulty: Int,
                          intellect: Int, charm: Int, seed: UInt32) -> CivicDecision {
    precondition((1...3).contains(difficulty))
    var rng = RandomState(seed)
    let spend = root(gold) / 2
    let threshold = (irrigation ? 105 : 110) - level
    guard level < 100, gold > level, rng.draw(100) < threshold, spend >= 4 * difficulty else {
        return CivicDecision(seed: rng.seed, level: level, gold: gold, acted: false)
    }
    let effective = spend * (100 - level / 2) / 100
    let ability = intellect + charm / 2
    let base = root(ability * effective) / ((difficulty + 1) / 2)
    let gain = max(0, root(base) - difficulty)
    return CivicDecision(seed: rng.seed, level: min(100, level + gain), gold: gold - spend, acted: true)
}
