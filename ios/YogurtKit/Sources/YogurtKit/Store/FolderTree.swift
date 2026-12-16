import Foundation

/// Folders nest through `parentId`. A parent that isn't in the list, or a loop, counts as the top level, the same as
/// the desktop's app/src/shared/folderTree.ts. The list keeps its order among siblings.
public struct FolderTree: Sendable {
    public let folders: [Folder]
    private let byId: [String: Folder]

    public init(_ folders: [Folder]) {
        self.folders = folders
        byId = Dictionary(folders.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    }

    /// the parent as the tree sees it: nil at the top level
    public func parent(of id: String) -> String? {
        guard let parent = byId[id]?.parentId, byId[parent] != nil else { return nil }
        var seen: Set<String> = [id]
        var at: String? = parent
        while let current = at {
            if seen.contains(current) { return nil }
            guard let next = byId[current] else { break }
            seen.insert(current)
            at = next.parentId
        }
        return parent
    }

    /// the folders directly inside `parentId` (nil: the top level)
    public func children(of parentId: String? = nil) -> [Folder] { folders.filter { parent(of: $0.id) == parentId } }

    /// every folder below `id`, parents before their children
    public func descendants(of id: String) -> [Folder] { children(of: id).flatMap { [$0] + descendants(of: $0.id) } }

    /// `id` and every folder below it: what "this folder" means to Ask and search
    public func subtreeIds(of id: String) -> [String] { [id] + descendants(of: id).map(\.id) }

    /// from the top-level folder down to `id` itself; empty when `id` isn't in the list
    public func path(to id: String) -> [Folder] {
        var out: [Folder] = []
        var at: String? = id
        while let current = at, let folder = byId[current] { out.insert(folder, at: 0); at = parent(of: current) }
        return out
    }

    /// "Acme › Project 1"
    public func pathName(of id: String) -> String { path(to: id).map(\.name).joined(separator: " › ") }
}

extension Store {
    public func folderTree() -> FolderTree { FolderTree(folders()) }
}
