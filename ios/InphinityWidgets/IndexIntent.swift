import AppIntents
import WidgetKit
import InphinityKit

/// An index the user can pick when editing a widget (touch and hold → Edit Widget).
struct IndexEntity: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Index"
    static let defaultQuery = IndexEntityQuery()

    /// Lowercase contract address.
    let id: String
    let symbol: String
    let name: String

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(symbol)", subtitle: "\(name)")
    }

    static let mag7 = IndexEntity(id: InphinityAPI.defaultIndex, symbol: "MAG7", name: "MAG7")
}

struct IndexEntityQuery: EntityQuery {
    func entities(for identifiers: [IndexEntity.ID]) async throws -> [IndexEntity] {
        let all = (try? await suggestedEntities()) ?? []
        return identifiers.compactMap { id in all.first { $0.id == id.lowercased() } }
    }

    /// The live stock indexes, most held first (the web list's default order).
    func suggestedEntities() async throws -> [IndexEntity] {
        try await InphinityAPI().indexes()
            .sorted { ($0.navUsd ?? -1) > ($1.navUsd ?? -1) }
            .map { IndexEntity(id: $0.address.lowercased(), symbol: $0.symbol, name: $0.name) }
    }

    func defaultResult() async -> IndexEntity? { .mag7 }
}

/// The small and Lock Screen widgets' setting: which index to follow.
struct SelectIndexIntent: WidgetConfigurationIntent {
    static var title: LocalizedStringResource { "Choose an index" }
    static var description: IntentDescription { "Pick the index this widget follows." }

    @Parameter(title: "Index")
    var index: IndexEntity?

    init() {}
    init(index: IndexEntity) { self.index = index }
}
