import SwiftUI
import MapKit
import SwiftData
import GPSTornerCore

struct SelectedPlace: Equatable {
    var point: GeoPoint
    var name: String?
}

struct MapScreen: View {
    @Environment(SimulationController.self) private var sim
    @Environment(RealLocationMonitor.self) private var real
    @Environment(AppSettings.self) private var settings
    @Environment(\.modelContext) private var context

    @State private var camera: MapCameraPosition = .userLocation(fallback: .region(MKCoordinateRegion(center: .init(latitude: 50.0875, longitude: 14.4213), span: .init(latitudeDelta: 0.08, longitudeDelta: 0.08))))
    @State private var selected: SelectedPlace?
    @State private var search = SearchModel()
    @State private var follow = true
    @State private var searching = false
    @State private var showAirports = false
    @State private var visibleRegion: MKCoordinateRegion?
    @FocusState private var searchFocused: Bool

    var body: some View {
        ZStack(alignment: .top) {
            MapReader { proxy in
                Map(position: $camera) {
                    if settings.showRealLocation { UserAnnotation() }
                    if sim.routePath.count > 1 {
                        MapPolyline(coordinates: sim.routePath.map(\.clCoordinate))
                            .stroke(Color.accentColor.gradient, style: StrokeStyle(lineWidth: 6, lineCap: .round, lineJoin: .round))
                    }
                    if case let .circle(c, r)? = sim.walkArea {
                        MapCircle(center: c.clCoordinate, radius: r).foregroundStyle(Color.accentColor.opacity(0.12)).stroke(Color.accentColor, lineWidth: 2)
                    }
                    if let p = sim.simulatedPosition {
                        Annotation("Simulovaná poloha", coordinate: p.clCoordinate, anchor: .center) {
                            SimulatedDot(heading: sim.sample?.heading ?? 0, moving: sim.isMoving, color: sim.truth.color)
                        }
                        .annotationTitles(.hidden)
                    }
                    if let s = selected {
                        Marker(s.name ?? "Vybrané místo", systemImage: "mappin", coordinate: s.point.clCoordinate).tint(.red)
                    }
                }
                .mapStyle(settings.mapStyle3D ? .standard(elevation: .realistic, pointsOfInterest: .all) : .standard(pointsOfInterest: .all))
                .mapControls { MapCompass(); MapScaleView(); MapPitchToggle() }
                .onMapCameraChange(frequency: .onEnd) { ctx in
                    visibleRegion = ctx.region
                    search.setRegion(ctx.region)
                }
                .simultaneousGesture(
                    LongPressGesture(minimumDuration: 0.45)
                        .sequenced(before: DragGesture(minimumDistance: 0, coordinateSpace: .local))
                        .onEnded { value in
                            if case .second(true, let drag?) = value, let c = proxy.convert(drag.location, from: .local) {
                                select(GeoPoint(c), name: nil)
                            }
                        }
                )
            }
            .ignoresSafeArea(edges: .top)

            VStack(spacing: 8) {
                searchBar
                if searching { searchResults }
                HStack {
                    if sim.isActive { TruthBadge(truth: sim.truth, compact: true) }
                    Spacer()
                    mapButtons
                }
            }
            .padding(.horizontal)
            .padding(.top, 4)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 10) {
                if let n = sim.notice { NoticeBanner(text: n) { sim.dismissNotice() } }
                if let s = selected { SelectedPlaceCard(place: s, close: { selected = nil }, onDone: { selected = nil }, showAirports: $showAirports) }
                ControlPanel(showAirports: $showAirports)
            }
            .padding(.horizontal, 12)
            .padding(.bottom, 6)
            .animation(.snappy, value: selected)
        }
        .onChange(of: sim.simulatedPosition) { _, p in
            guard follow, let p else { return }
            withAnimation(.easeInOut(duration: 0.25)) {
                camera = .camera(MapCamera(centerCoordinate: p.clCoordinate, distance: currentDistance, heading: 0, pitch: settings.mapStyle3D ? 40 : 0))
            }
        }
        .sheet(isPresented: $showAirports) { AirportPickerSheet().presentationDetents([.large]) }
    }

    private var currentDistance: Double {
        guard let r = visibleRegion else { return 3000 }
        return max(400, min(2_000_000, r.span.latitudeDelta * 111_000 * 2.2))
    }

    private func select(_ p: GeoPoint, name: String?) {
        selected = SelectedPlace(point: p, name: name)
        follow = false
        sim.haptic.tap(settings)
        if name == nil {
            Task {
                let n = await ReverseGeocoder.name(for: p)
                if selected?.point == p { selected?.name = n }
            }
        }
    }

    private var searchBar: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            TextField("Hledat adresu, místo nebo souřadnice", text: $search.query)
                .focused($searchFocused)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.search)
                .onSubmit { if let c = search.coordinate { choose(c, name: nil) } }
            if !search.query.isEmpty {
                Button { search.clear() } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                    .accessibilityLabel("Vymazat hledání")
            }
        }
        .padding(.horizontal, 14).frame(height: 48)
        .glassCapsule()
        .onChange(of: searchFocused) { _, f in withAnimation(.snappy) { searching = f || !search.query.isEmpty } }
        .onChange(of: search.query) { _, q in withAnimation(.snappy) { searching = searchFocused || !q.isEmpty } }
    }

    private var searchResults: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let c = search.coordinate {
                resultRow(title: "Souřadnice", subtitle: Format.coordinate(c), symbol: "scope") { choose(c, name: nil) }
            }
            ForEach(search.completions, id: \.self) { item in
                resultRow(title: item.title, subtitle: item.subtitle, symbol: "mappin.circle.fill") {
                    Task { if let r = await search.resolve(item) { choose(r.0, name: r.1) } }
                }
            }
            if let e = search.error { Text(e).font(.footnote).foregroundStyle(.red).padding() }
            if search.coordinate == nil && search.completions.isEmpty && search.query.count >= 2 {
                Text("Žádné výsledky").font(.footnote).foregroundStyle(.secondary).padding()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .glassCard(cornerRadius: 22)
        .transition(.move(edge: .top).combined(with: .opacity))
    }

    private func resultRow(title: String, subtitle: String, symbol: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Image(systemName: symbol).font(.title3).foregroundStyle(.tint)
                VStack(alignment: .leading) {
                    Text(title).font(.body).foregroundStyle(.primary).lineLimit(1)
                    if !subtitle.isEmpty { Text(subtitle).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                }
                Spacer()
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func choose(_ p: GeoPoint, name: String?) {
        searchFocused = false
        search.clear()
        searching = false
        select(p, name: name)
        withAnimation { camera = .camera(MapCamera(centerCoordinate: p.clCoordinate, distance: 2500, heading: 0, pitch: 0)) }
    }

    private var mapButtons: some View {
        VStack(spacing: 10) {
            Button {
                follow = true
                if let p = sim.simulatedPosition {
                    withAnimation { camera = .camera(MapCamera(centerCoordinate: p.clCoordinate, distance: currentDistance, heading: 0, pitch: 0)) }
                } else {
                    real.start()
                    withAnimation { camera = .userLocation(fallback: .automatic) }
                }
            } label: {
                Image(systemName: follow ? "location.fill" : "location").font(.title3).frame(width: 46, height: 46)
            }
            .buttonStyle(.plain)
            .glassCircle()
            .accessibilityLabel("Vycentrovat na polohu")
        }
    }
}

struct SimulatedDot: View {
    var heading: Double
    var moving: Bool
    var color: Color
    @State private var pulse = false

    var body: some View {
        ZStack {
            Circle().fill(Color.accentColor.opacity(0.25)).frame(width: 46, height: 46).scaleEffect(pulse ? 1.25 : 0.8).opacity(pulse ? 0 : 1)
            if moving {
                Image(systemName: "location.north.fill").font(.system(size: 14, weight: .bold)).foregroundStyle(.white)
                    .rotationEffect(.degrees(heading)).frame(width: 26, height: 26).background(Color.accentColor, in: Circle())
                    .overlay(Circle().stroke(.white, lineWidth: 3))
            } else {
                Circle().fill(Color.accentColor).frame(width: 22, height: 22).overlay(Circle().stroke(.white, lineWidth: 3))
            }
            Circle().fill(color).frame(width: 9, height: 9).offset(x: 12, y: -12).overlay(Circle().stroke(.white, lineWidth: 1.5).offset(x: 12, y: -12))
        }
        .shadow(color: .black.opacity(0.25), radius: 4, y: 2)
        .onAppear { withAnimation(.easeOut(duration: 1.6).repeatForever(autoreverses: false)) { pulse = true } }
    }
}

struct NoticeBanner: View {
    var text: String
    var dismiss: () -> Void
    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: "info.circle.fill").foregroundStyle(.yellow)
            Text(text).font(.footnote)
            Spacer()
            Button(action: dismiss) { Image(systemName: "xmark").font(.footnote.weight(.bold)) }.buttonStyle(.plain).accessibilityLabel("Zavřít")
        }
        .padding(12)
        .glassCard(cornerRadius: 18)
    }
}
