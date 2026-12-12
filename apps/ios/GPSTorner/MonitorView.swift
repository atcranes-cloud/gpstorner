import MapKit
import SwiftUI

struct MonitorView: View {
    @EnvironmentObject private var monitor: LocationMonitor
    @State private var camera: MapCameraPosition = .userLocation(fallback: .automatic)
    @State private var copied = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Map(position: $camera) {
                        if let s = monitor.latest {
                            Annotation("", coordinate: s.coordinate) {
                                Circle().fill(Color("AccentColor")).frame(width: 18, height: 18)
                                    .overlay(Circle().stroke(.white, lineWidth: 3))
                                    .shadow(radius: 4)
                            }
                        }
                    }
                    .mapControls { MapCompass(); MapScaleView() }
                    .frame(height: 300)
                    .clipShape(RoundedRectangle(cornerRadius: 16))

                    statusCard

                    if !monitor.history.isEmpty {
                        HStack {
                            Text("Recent updates").font(.headline)
                            Spacer()
                            Button("Clear") { monitor.clearHistory() }.font(.subheadline)
                        }
                        ForEach(monitor.history.prefix(20)) { s in
                            HStack {
                                Text(Self.coord(s)).font(.system(.footnote, design: .monospaced))
                                Spacer()
                                Text(s.timestamp, style: .time).font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                    }
                }
                .padding()
            }
            .background(Color(red: 0x0D / 255, green: 0x0F / 255, blue: 0x12 / 255))
            .navigationTitle("GPSTorner")
            .onAppear { monitor.start() }
            .onChange(of: monitor.latest) { _, s in
                if let s { withAnimation { camera = .region(MKCoordinateRegion(center: s.coordinate, latitudinalMeters: 1500, longitudinalMeters: 1500)) } }
            }
        }
    }

    @ViewBuilder private var statusCard: some View {
        VStack(alignment: .leading, spacing: 8) {
            switch monitor.authorization {
            case .denied, .restricted:
                Label("Location access denied", systemImage: "location.slash").font(.headline)
                Text("Allow location access in Settings → Privacy & Security → Location Services → GPSTorner.").foregroundStyle(.secondary)
                Button("Open Settings") { if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) } }
            case .notDetermined:
                Label("Waiting for permission", systemImage: "location").font(.headline)
            default:
                if let s = monitor.latest {
                    HStack {
                        Text("Location reported by iOS").font(.headline)
                        Spacer()
                        badge(for: s.simulated)
                    }
                    Text(Self.coord(s)).font(.system(.title3, design: .monospaced))
                    Text("Accuracy ±\(Int(s.accuracy.rounded())) m · \(s.timestamp.formatted(date: .omitted, time: .standard))")
                        .font(.footnote).foregroundStyle(.secondary)
                    Button(copied ? "Copied" : "Copy coordinates") {
                        UIPasteboard.general.string = Self.coord(s)
                        copied = true
                        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { copied = false }
                    }
                } else {
                    Label("Waiting for the first location…", systemImage: "hourglass").font(.headline)
                }
            }
            if let e = monitor.lastError { Text(e).font(.footnote).foregroundStyle(.red) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(RoundedRectangle(cornerRadius: 16).fill(Color(red: 0x1A / 255, green: 0x1D / 255, blue: 0x22 / 255)))
    }

    @ViewBuilder private func badge(for simulated: Bool?) -> some View {
        switch simulated {
        case .some(true): Text("Simulated").font(.caption.bold()).padding(.horizontal, 8).padding(.vertical, 4).background(Capsule().fill(Color("AccentColor").opacity(0.25)))
        case .some(false): Text("Real GPS").font(.caption.bold()).padding(.horizontal, 8).padding(.vertical, 4).background(Capsule().fill(Color.green.opacity(0.25)))
        case .none: Text("Source unknown").font(.caption).foregroundStyle(.secondary)
        }
    }

    static func coord(_ s: LocationMonitor.Sample) -> String {
        String(format: "%.6f, %.6f", s.coordinate.latitude, s.coordinate.longitude)
    }
}
