import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { test } from 'node:test';
import { Pool } from '../../../packages/persistence/src/index.js';
import { configuration } from '../../../tools/database/config.js';

test('100000 node PostgreSQL adjacency, bounded reads, transactional split and dependency DAG', async () => {
  const pool = new Pool({
    ...configuration('vega_test', 'migrator'),
    statement_timeout: 120000,
    max: 4,
  });
  const client = await pool.connect();
  try {
    assert.equal((await client.query('select current_database() as db')).rows[0].db, 'vega_test');
    await client.query('DROP SCHEMA IF EXISTS vega_tree_probe CASCADE');
    await client.query(readFileSync('prototype/tree/tree.sql', 'utf8'));
    const start = performance.now();
    await client.query(
      "INSERT INTO vega_tree_probe.nodes SELECT 1,n,CASE WHEN n=1 THEN NULL ELSE ((n-2)/10)+1 END,'Node '||n FROM generate_series(1,100000) n",
    );
    const loadMs = performance.now() - start;
    await client.query("INSERT INTO vega_tree_probe.nodes VALUES(2,200001,NULL,'Other project')");
    await client.query('ANALYZE vega_tree_probe.nodes');
    const subtree = `WITH RECURSIVE subtree AS (SELECT * FROM vega_tree_probe.nodes WHERE project_id=1 AND id=$1 UNION ALL SELECT n.* FROM vega_tree_probe.nodes n JOIN subtree s ON n.parent_id=s.id WHERE n.project_id=1) SELECT count(*)::integer AS count FROM subtree`;
    const timings: number[] = [];
    for (let run = 0; run < 10; run++) {
      const at = performance.now();
      const result = await client.query(subtree, [2]);
      assert.ok(result.rows[0].count > 1000);
      timings.push(performance.now() - at);
    }
    const plan = (await client.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + subtree, [2]))
      .rows;
    const page = await client.query(
      'SELECT id FROM vega_tree_probe.nodes WHERE project_id=1 AND parent_id=1 AND id>0 ORDER BY id LIMIT 50',
    );
    assert.equal(page.rows.length, 10);
    await assert.rejects(
      client.query('UPDATE vega_tree_probe.nodes SET parent_id=12 WHERE project_id=1 AND id=1'),
      /TREE_CYCLE/,
    );
    await assert.rejects(
      client.query('UPDATE vega_tree_probe.nodes SET parent_id=200001 WHERE project_id=1 AND id=2'),
      /foreign key/,
    );
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(78341,1)');
    await client.query("INSERT INTO vega_tree_probe.nodes VALUES(1,100001,1,'Split scene')");
    await client.query(
      'UPDATE vega_tree_probe.nodes SET parent_id=100001 WHERE project_id=1 AND id=12',
    );
    await client.query('COMMIT');
    assert.equal(
      (
        await client.query(
          'SELECT parent_id FROM vega_tree_probe.nodes WHERE project_id=1 AND id=12',
        )
      ).rows[0].parent_id,
      '100001',
    );
    await client.query('INSERT INTO vega_tree_probe.edges VALUES(1,2,3),(1,3,4)');
    await assert.rejects(
      client.query('INSERT INTO vega_tree_probe.edges VALUES(1,4,2)'),
      /DAG_CYCLE/,
    );
    await assert.rejects(
      client.query('INSERT INTO vega_tree_probe.edges VALUES(1,2,200001)'),
      /foreign key/,
    );
    const reachable = await client.query(
      'WITH RECURSIVE walk(id) AS (SELECT 2::bigint UNION SELECT e.target_id FROM vega_tree_probe.edges e JOIN walk w ON e.source_id=w.id WHERE e.project_id=1) SELECT id FROM walk ORDER BY id',
    );
    assert.deepEqual(
      reachable.rows.map((row) => row.id),
      ['2', '3', '4'],
    );
    // Exercise transitive impact at the same target node count, not only a tiny cycle example.
    const dagLoadStart = performance.now();
    // Fixture-only bulk loader: every target > source proves this generated graph is acyclic.
    // Keep composite foreign keys active; production commands never disable this trigger.
    await client.query('BEGIN');
    try {
      await client.query('ALTER TABLE vega_tree_probe.edges DISABLE TRIGGER guard_edge');
      await client.query(
        'INSERT INTO vega_tree_probe.edges SELECT 1,n,target FROM generate_series(1,50000) n CROSS JOIN LATERAL (VALUES(n*2),(n*2+1)) children(target) WHERE target<=100000 ON CONFLICT DO NOTHING',
      );
      await client.query('ALTER TABLE vega_tree_probe.edges ENABLE TRIGGER guard_edge');
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
    await client.query('ANALYZE vega_tree_probe.edges');
    const dagLoadMs = performance.now() - dagLoadStart;
    const dagWalk = `WITH RECURSIVE impact(id) AS (SELECT 1::bigint UNION SELECT e.target_id FROM vega_tree_probe.edges e JOIN impact i ON e.source_id=i.id WHERE e.project_id=1) SELECT count(*)::integer AS count FROM impact`;
    const dagWalkStart = performance.now();
    assert.equal((await client.query(dagWalk)).rows[0].count, 100000);
    const dagWalkMs = performance.now() - dagWalkStart;
    await assert.rejects(
      client.query('INSERT INTO vega_tree_probe.edges VALUES(1,100000,1)'),
      /DAG_CYCLE/,
    );
    await client.query(
      "INSERT INTO vega_tree_probe.nodes VALUES(3,300001,NULL,'Concurrent A'),(3,300002,NULL,'Concurrent B')",
    );
    const competing = await Promise.allSettled([
      pool.query(
        'UPDATE vega_tree_probe.nodes SET parent_id=300002 WHERE project_id=3 AND id=300001',
      ),
      pool.query(
        'UPDATE vega_tree_probe.nodes SET parent_id=300001 WHERE project_id=3 AND id=300002',
      ),
    ]);
    assert.equal(competing.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(competing.filter((result) => result.status === 'rejected').length, 1);
    mkdirSync('artifacts/stage-13', { recursive: true });
    writeFileSync('artifacts/stage-13/query-plan.json', JSON.stringify(plan, null, 2));
    writeFileSync(
      'artifacts/stage-13/dag-query-plan.json',
      JSON.stringify(
        (await client.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + dagWalk)).rows,
        null,
        2,
      ),
    );
    timings.sort((a, b) => a - b);
    const metrics = {
      rows: 100000,
      load_ms: loadMs,
      subtree_p50_ms: timings[4],
      subtree_max_ms: timings[9],
      samples: 10,
      child_page_limit: 50,
      dag_nodes: 100000,
      dag_load_ms: dagLoadMs,
      dag_walk_ms: dagWalkMs,
      recursive_query: 'count only; never whole-tree transfer to browser',
    };
    writeFileSync('artifacts/stage-13/metrics.json', JSON.stringify(metrics, null, 2));
    console.log(metrics);
  } finally {
    await client.query('ROLLBACK');
    client.release();
    await pool.end();
  }
});
