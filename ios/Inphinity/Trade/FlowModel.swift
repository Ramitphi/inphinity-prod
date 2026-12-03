import Foundation
import Observation
import InphinityKit

/// One user action's wallet steps for SwiftUI: wraps InphinityKit's `StepFlow` (the web's `useFlow`) and holds the
/// one-tap lock from the first tap until the action ends, so a second tap does nothing (DECISIONS §14).
@MainActor
@Observable
final class FlowModel {
    private(set) var steps: [StepState] = []
    private(set) var busy = false
    /// An in-between line on the button ("Checking Bankr's transactions…").
    private(set) var status: String?
    /// Why planning stopped before any wallet step (a refused build-create, a failed read).
    private(set) var planError: String?
    @ObservationIgnored private let flow = StepFlow()

    init() {
        flow.onChange = { [weak self] in
            guard let self else { return }
            self.steps = self.flow.steps
        }
    }

    var failed: Bool { steps.contains { $0.status == .failed } }
    var inFlow: Bool { !steps.isEmpty }
    var finished: Bool { flow.finished }

    /// Works out the steps with `plan` (reads only; nil stops quietly, a throw shows `planError`), then runs them.
    /// `onDone` gets every step's result once the last one succeeds.
    func go(_ label: String? = nil, plan: () async throws -> [StepDef]?, runner: TxRunner,
            errorText: @escaping @Sendable (Error) -> String = { ErrorText.friendly($0) },
            onDone: ([TxDone]) async -> Void) async {
        guard !busy else { return }
        busy = true
        status = label
        planError = nil
        defer { busy = false; status = nil }
        let defs: [StepDef]
        do {
            guard let d = try await plan(), !d.isEmpty else { return }
            defs = d
        } catch {
            planError = errorText(error)
            return
        }
        status = nil
        if await flow.start(defs, runner: runner, errorText: errorText) { await onDone(flow.results) }
    }

    func retry(onDone: ([TxDone]) async -> Void) async {
        guard !busy else { return }
        busy = true
        defer { busy = false }
        if await flow.retry() { await onDone(flow.results) }
    }

    func reset() {
        guard !busy else { return }
        flow.reset()
        steps = []
        planError = nil
    }

    /// The button's text while busy: the running step's own words, "(2 of 3)".
    var busyLabel: String? {
        if let status { return status }
        guard let i = steps.firstIndex(where: { $0.status != .done && $0.status != .todo }) else { return nil }
        let n = steps.count > 1 ? " (\(i + 1) of \(steps.count))" : ""
        switch steps[i].status {
        case .switching: return "Switch to Base in your wallet…"
        case .wallet: return "Confirm in your wallet\(n)…"
        case .confirming: return "Waiting for Base\(n)…"
        default: return nil
        }
    }
}
