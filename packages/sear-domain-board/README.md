# sear-domain-board

The persistent Board document holds spatial records with stable node IDs, resource type and resource ID, finite signed world coordinates, positive dimensions and layer order. `BoardNodeCollection` reuses the shared validated document collection and produces detached snapshots. Resource content lives with its owning editor. Camera state and rendered geometry are presentation concerns.
