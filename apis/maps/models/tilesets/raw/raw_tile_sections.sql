select *
from read_json(
    'data/tile_sections.jsonl',
    format = 'newline_delimited',
    columns = {
        name: 'varchar', section: 'varchar', sha256: 'varchar', bytes: 'bigint', input_summary: 'varchar'
    }
)
