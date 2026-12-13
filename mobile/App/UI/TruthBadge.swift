import SwiftUI

/// Always-visible statement of what the simulation really does.
struct TruthBadge: View {
    var truth: OutputTruth
    var compact = false
    @State private var showInfo = false

    var body: some View {
        Button { showInfo = true } label: {
            HStack(spacing: 6) {
                Image(systemName: truth.symbol).foregroundStyle(truth.color)
                Text(truth.title).font(compact ? .caption.weight(.semibold) : .footnote.weight(.semibold))
                    .foregroundStyle(.primary)
                Image(systemName: "info.circle").font(.caption2).foregroundStyle(.secondary)
            }
            .padding(.horizontal, 10).padding(.vertical, 6)
        }
        .buttonStyle(.plain)
        .glassCapsule()
        .accessibilityLabel("Stav simulace: \(truth.title)")
        .sheet(isPresented: $showInfo) { TruthExplainer(current: truth).presentationDetents([.medium, .large]) }
    }
}

struct TruthExplainer: View {
    var current: OutputTruth
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Label { VStack(alignment: .leading) { Text(current.title).bold(); Text(current.detail).font(.callout).foregroundStyle(.secondary) } }
                    icon: { Image(systemName: current.symbol).foregroundStyle(current.color) }
                } header: { Text("Právě teď") }
                Section("Tři úrovně – GPSTorner je nikdy nezaměňuje") {
                    row("1. Jen v aplikaci", "iphone.slash", .orange, "Bod se pohybuje pouze na mapě GPSTorner. Poloha iPhonu ani ostatní aplikace se nemění. Funguje vždy a všude, bez počítače.")
                    row("2. Odesláno do iOS", "antenna.radiowaves.left.and.right", .yellow, "Souřadnice byly předány vývojářské službě iOS (stejné, jakou používá Xcode). Dokud to nepotvrdí Core Location, není to považováno za úspěch.")
                    row("3. Ověřeno", "checkmark.seal.fill", .green, "Core Location hlásí simulovanou polohu (a iOS ji označuje jako simulovanou softwarem). Teprve tehdy ji vidí i ostatní aplikace.")
                }
                Section("Proč to iPhone sám neumí") {
                    Text("iOS nedovoluje žádné běžné aplikaci měnit systémovou polohu. Jediná podporovaná cesta je vývojářská služba simulace polohy – ta vyžaduje Vývojářský režim, vlastní párovací záznam a připojení přes LocalDevVPN. Podrobnosti v Nastavení › Poloha iPhonu.")
                        .font(.callout)
                }
            }
            .navigationTitle("Co se skutečně děje")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Hotovo") { dismiss() } } }
        }
    }

    private func row(_ t: String, _ s: String, _ c: Color, _ d: String) -> some View {
        Label { VStack(alignment: .leading, spacing: 4) { Text(t).bold(); Text(d).font(.callout).foregroundStyle(.secondary) } }
        icon: { Image(systemName: s).foregroundStyle(c) }
    }
}
