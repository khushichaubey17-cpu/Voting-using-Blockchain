# College ballot: blockchain voting with anonymous ballots

## Run (Node 20 or 22, internet needed)
1. `npm install`
2. `npm test`
3. Terminal 1: `npm run chain`
4. Copy `.env.example` to `.env` and fill it in.
5. Terminal 2: `npm run deploy`, then `npm run server`
6. Terminal 3: `npm run web`, then open the printed address.

## Try it
1. Log in as admin (`admin@tcet.in`; the code prints in the server terminal) and create an election.
2. Log in as a candidate with an email you added, and save campaign points.
3. Log in as a voter with any allowed email and register.
4. As admin, open voting. As that voter (same browser), vote. As admin, close voting.

Vote counts are hidden by the server from voters and candidates until closing.
The contract itself is still readable by anyone with access to the blockchain.

## How it works
The browser creates a secret identity. Only its commitment goes on chain. To vote,
the browser builds a zero-knowledge proof of membership; the server relays it.

## Limits (put these in your report)
- The admin is trusted: they could register fake voters.
- The running tally is public while voting is open.
- With very few voters, or by timing and server logs, a voter may be identified.
- The relayer can refuse to submit a vote.
- Clearing browser storage loses the voting identity.
- Data is in a JSON file, and there is no rate limiting. Not for real elections.

## Next steps
Database, student login, rate limiting, Slither scan, CI, more tests, testnet deploy.
