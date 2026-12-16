# Research an operation

## Decide what to investigate

When correctness depends on an outside contract, delayed effect or competing writers, trace the operation from intent to final state before choosing a fix. Include every entry point, retry, startup repair and fallback touching that state. A local rename or a pure formatting change needs no lookup.

Use solo-research for open questions. Check the actual protocol, platform and pinned version against primary sources. Compare relevant paths in maintained implementations at fixed revisions. Say which guarantees transfer, which assumptions differ and what the local tests must prove. Reuse answers while they still apply. If another path appears, extend the same map, resolve only the new uncertainty and exercise affected siblings together. If a critical assumption remains open, isolate it with a safe probe or report the blocker.

### A queued write

For a delayed review, capture host, repository, pull request and commit at approval. Change each independently while waiting and assert zero writes to a changed destination. Check the project's [API version](https://docs.github.com/en/rest/about-the-rest-api/api-versions), [review commit](https://docs.github.com/en/rest/pulls/reviews?apiVersion=2022-11-28#create-a-review-for-a-pull-request) and [merge condition](https://docs.github.com/en/rest/pulls/pulls?apiVersion=2022-11-28#merge-a-pull-request). Compare [CLI merge](https://github.com/cli/cli/blob/402901daf95f1035868ff9b3ca73ed4e5a9c9e5c/pkg/cmd/pr/merge/http.go) with [CLI create](https://github.com/cli/cli/blob/402901daf95f1035868ff9b3ca73ed4e5a9c9e5c/pkg/cmd/pr/create/create.go). Carry the expected head into a conditional merge. A preflight lookup alone leaves a race. Drop the response after applying a fake write. Following [RFC 9110 §9.2.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2), reconcile the exact effect before considering replay. Hold an uncertain result if duplicate effects remain possible.

### Shared storage

Check the target runtime and filesystem guarantees. Queue two replacements expecting the same old value. Pause one, complete the other and resume. Require a fresh comparison inside the shared write boundary. Restart with stale data and delay a live reply through timeout. Assert startup preserves the winner and fallback never competes with a possible live writer. A successful single save proves neither.
