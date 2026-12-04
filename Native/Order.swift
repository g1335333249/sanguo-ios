public struct RegionSummary: Codable {
    public var no, troops, count, rating: Int
    public var busy: Bool

    public init(no: Int, officers: [Officer], busy: Bool) {
        self.no = no
        self.busy = busy
        troops = officers.reduce(0) { $0 + $1.troops }
        count = officers.count
        rating = officers.first.map { ($0.intellect + $0.might + $0.charm) / 3 } ?? 0
    }
}

public struct FactionSummary: Codable {
    public var id: Int
    public var capitalFirst: Bool
    public var regions: [RegionSummary]

    public init(id: Int, capitalFirst: Bool, regions: [RegionSummary]) {
        self.id = id
        self.capitalFirst = capitalFirst
        self.regions = regions
    }
}

public struct FactionOrder: Codable, Equatable {
    public let id, score: Int
    public let regions: [Int]
}

/// 039DB4 and 039EB6. Input regions must follow the current list order.
public func turnOrder(_ factions: [FactionSummary]) -> [FactionOrder] {
    var order = [FactionOrder]()
    for faction in factions.sorted(by: { $0.id < $1.id }) {
        var regions = faction.regions
        guard let first = regions.first else { continue }
        if faction.capitalFirst && !first.busy && regions.count > 2 {
            for i in 1..<(regions.count - 1) {
                for j in (i + 1)..<regions.count {
                    let rating = regions[j].busy ? 0 : regions[j].rating
                    if rating > regions[i].rating { regions.swapAt(i, j) }
                }
            }
        }
        var score = 0
        for region in regions where !region.busy {
            score = (score + region.troops + 10 * region.count) & 65535
        }
        order.append(FactionOrder(id: faction.id, score: score, regions: regions.map(\.no)))
    }
    for i in order.indices {
        for j in (i + 1)..<order.count where order[j].score < order[i].score {
            order.swapAt(i, j)
        }
    }
    return order
}

/// Each value identifies a group in the dispatch table at 045B7E.
/// The controller must stop when the group signals completion or ownership changes.
public enum ActionGroup: Int {
    case local = 0, middle = 5, last = 9, expedition = 13
}

public struct RegionAgenda {
    private var schedule: [ActionGroup]
    private var nextIndex = 0
    private var advancedPlan = false

    public init(profile: Int) {
        precondition((0...2).contains(profile))
        switch profile {
        case 0: schedule = [.local, .middle, .local, .last, .expedition]
        case 1: schedule = [.local, .last, .expedition, .middle, .last]
        default: schedule = [.middle, .local, .middle, .last, .expedition]
        }
    }

    /// A pre-existing or newly set target can trigger one extra expedition.
    public mutating func next(hasPlan: Bool) -> ActionGroup? {
        guard nextIndex < schedule.count else { return nil }
        if hasPlan && !advancedPlan {
            advancedPlan = true
            return .expedition
        }
        defer { nextIndex += 1 }
        return schedule[nextIndex]
    }
}
