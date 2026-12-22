# MongoDB

## Before coding
- Check the server and driver versions, and the ODM such as Mongoose. Transactions need a replica set or sharded cluster.

## Rules
- Model documents by how they are read: embed bounded data, reference large or shared data.
- Avoid arrays that grow without limit; a document is limited to 16 MB.
- Enforce structure with schema validation in the ODM or database.
- Order compound indexes by equality, sort, range; check with `explain()`.
- Put `$match` early in aggregations. `$lookup` needs an index on the foreign field.
- Use atomic operators such as `$set` and `$inc` instead of read, change and save.
- Enforce uniqueness with a unique index, not with a check before insert.
- Return only needed fields, and page by an indexed key rather than a large `skip`.
- Validate input types; never pass request objects into a query, and avoid `$where`.
- Store money as `Decimal128` and dates as `Date`.

## Checks
- Make data changes repeatable and batched, and test them on a development database only.
