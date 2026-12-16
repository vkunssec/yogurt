import Foundation
import Testing
@testable import YogurtKit

private func folder(_ id: String, _ parent: String? = nil) -> Folder { Folder(id: id, name: id.uppercased(), createdAt: .distantPast, parentId: parent) }

@Suite struct FolderTreeTests {
    let tree = FolderTree([folder("a"), folder("b"), folder("a1", "a"), folder("a2", "a"), folder("a11", "a1")])

    @Test func childrenKeepTheListOrderAndSubtreesIncludeEveryDepth() {
        #expect(tree.children().map(\.id) == ["a", "b"])
        #expect(tree.children(of: "a").map(\.id) == ["a1", "a2"])
        #expect(tree.subtreeIds(of: "a") == ["a", "a1", "a11", "a2"])
        #expect(tree.subtreeIds(of: "b") == ["b"])
        #expect(tree.pathName(of: "a11") == "A › A1 › A11")
        #expect(tree.path(to: "nope").isEmpty)
    }

    @Test func anOrphanOrALoopReadsAsTopLevel() {
        let broken = FolderTree([folder("o", "gone"), folder("x", "y"), folder("y", "x"), folder("self", "self"), folder("ok")])
        #expect(Set(broken.children().map(\.id)) == ["o", "x", "y", "self", "ok"])
        #expect(broken.pathName(of: "o") == "O")
        #expect(broken.subtreeIds(of: "x") == ["x"])
    }
}
