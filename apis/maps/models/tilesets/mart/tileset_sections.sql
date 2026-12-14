select
    name,
    section,
    sha256,
    bytes,
    input_summary
from {{ ref('raw_tile_sections') }}
order by name, section
