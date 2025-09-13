const express = require('express')
const path = require('path')
const {open} = require('sqlite')
const sqlite3 = require('sqlite3')
const app = express()
const jwt = require('jsonwebtoken')
const bcrypt = require('bcrypt')

app.use(express.json())

const dbPath = path.join(__dirname, 'twitterClone.db')

let db = null

const initializeDBAndServer = async () => {
  try {
    db = await open({
      filename: dbPath,
      driver: sqlite3.Database,
    })
    app.listen(3000, () => {
      console.log('Server Running at http://localhost:3000/')
    })
  } catch (e) {
    console.log(`DB Error: ${e.message}`)
    process.exit(1)
  }
}

initializeDBAndServer()

//register

app.post('/register/', async (request, response) => {
  const {username, password, name, gender} = request.body
  const hashedPassword = await bcrypt.hash(password, 10)
  const selectUserQuery = `SELECT * FROM user WHERE username = '${username}'`
  const dbUser = await db.get(selectUserQuery)
  if (dbUser !== undefined) {
    response.status(400)
    response.send('User already exists')
  } else if (password.length < 6) {
    response.status(400)
    response.send('Password is too short')
  } else if (dbUser === undefined) {
    const createUserQuery = `
        INSERT INTO 
            user (name, username, password, gender)  
        VALUES 
            (
            '${name}',
            '${username}', 
            '${hashedPassword}', 
            '${gender}'
            )`
    const dbResponse = await db.run(createUserQuery)
    const newUserId = dbResponse.lastID
    response.status(200)
    response.send('User created successfully')
  }
})

//login
app.post('/login/', async (request, response) => {
  const {username, password} = request.body
  const selectUserQuery = `SELECT * FROM user WHERE username = '${username}'`
  const dbUser = await db.get(selectUserQuery)
  if (dbUser === undefined) {
    response.status(400)
    response.send('Invalid user')
  } else {
    const isPasswordMatched = await bcrypt.compare(password, dbUser.password)
    if (isPasswordMatched === true) {
      const payload = {
        username: username,
      }
      const jwtToken = jwt.sign(payload, 'MY_SECRET_TOKEN')
      console.log('Successful login of the user')
      response.send({jwtToken})
    } else {
      response.status(400)
      response.send('Invalid password')
    }
  }
})

//middleware to authenticate
const authenticateToken = (request, response, next) => {
  let jwtToken
  const authHeader = request.headers['authorization']
  if (authHeader !== undefined) {
    jwtToken = authHeader.split(' ')[1]
  }
  if (jwtToken === undefined) {
    response.status(401)
    response.send('Invalid JWT Token')
  } else {
    jwt.verify(jwtToken, 'MY_SECRET_TOKEN', async (error, payload) => {
      if (error) {
        response.status(401)
        response.send('Invalid JWT Token')
      } else {
        request.username = payload.username
        next()
      }
    })
  }
}

// GET tweets
app.get('/user/tweets/feed/', authenticateToken, async (request, response) => {
  const username = request.username
  const getUserIdQuery = `
  SELECT user_id AS userId
  FROM  user
  WHERE username = '${username}';
  `
  const getUser = await db.get(getUserIdQuery)
  const userId = getUser.userId

  const getuserQuery = `
    SELECT 
    user.username AS username, tweet.tweet AS tweet, tweet.date_time AS dateTime
    FROM follower INNER JOIN tweet 
    ON follower.following_user_id = tweet.user_id 
    INNER JOIN user ON tweet.user_id = user.user_id
    WHERE follower.follower_user_id = ${userId}
    ORDER BY tweet.date_time DESC
    LIMIT 4
    OFFSET 0;
  `
  const list = await db.all(getuserQuery)
  response.send(
    list.map(each => ({
      username: each.username,
      tweet: each.tweet,
      dateTime: each.dateTime,
    })),
  )
})

//Get user following
app.get('/user/following/', authenticateToken, async (request, response) => {
  const username = request.username
  const getUserIdQuery = `
  SELECT user_id AS userId
  FROM  user
  WHERE username = '${username}';
  `
  const getUser = await db.get(getUserIdQuery)
  const userId = getUser.userId
  const getuserQuery = `
    SELECT 
    user.name AS name
    FROM follower 
    INNER JOIN user ON follower.following_user_id = user.user_id
    WHERE follower.follower_user_id = ${userId};
`
  const list = await db.all(getuserQuery)
  response.send(
    list.map(each => ({
      name: each.name,
    })),
  )
})

//Get user followers

app.get('/user/followers/', authenticateToken, async (request, response) => {
  const username = request.username
  const getUserIdQuery = `
  SELECT user_id AS userId
  FROM  user
  WHERE username = '${username}';
  `
  const getUser = await db.get(getUserIdQuery)
  const userId = getUser.userId
  const getuserQuery = `
    SELECT 
    user.name AS name
    FROM follower 
    INNER JOIN user ON follower.follower_user_id = user.user_id
    WHERE follower.following_user_id = ${userId};
`
  const list = await db.all(getuserQuery)
  response.send(
    list.map(each => ({
      name: each.name,
    })),
  )
})

//Get tweet info

app.get('/tweets/:tweetId/', authenticateToken, async (request, response) => {
  const username = request.username
  const {tweetId} = request.params
  const getUserIdQuery = `
  SELECT user_id AS userId
  FROM  user
  WHERE username = '${username}';
  `
  const getUser = await db.get(getUserIdQuery)
  const userId = getUser.userId

  const tweetAdminId = `
    SELECT user_id
    FROM tweet
    WHERE tweet_id = ${tweetId};
  `

  const admin = await db.get(tweetAdminId)
  const seeFollowerQuery = `
  SELECT *
  FROM follower 
  WHERE follower.following_user_id = ${admin.user_id}
  AND follower.follower_user_id = ${userId};
  `

  const check = await db.get(seeFollowerQuery)

  if (!check) {
    response.status(401)
    response.send('Invalid Request')
    return
  } else {
    const tweetQuery = `
      SELECT tweet.tweet AS tweet, COUNT( DISTINCT like.like_id) AS likes,
      COUNT( DISTINCT reply.reply_id) AS replies,
      tweet.date_time AS dateTime
      FROM 
      (tweet LEFT JOIN reply ON tweet.tweet_id = reply.tweet_id) AS T
      LEFT JOIN like ON T.tweet_id = like.tweet_id
      WHERE tweet.tweet_id = ${tweetId};
    `
    const info = await db.get(tweetQuery)
    response.send({
      tweet: info.tweet,
      likes: info.likes,
      replies: info.replies,
      dateTime: info.dateTime,
    })
  }
})

//Get likes names

app.get(
  '/tweets/:tweetId/likes/',
  authenticateToken,
  async (request, response) => {
    const username = request.username
    const {tweetId} = request.params
    const getUserIdQuery = `
    SELECT user_id AS userId
    FROM  user
    WHERE username = '${username}';
    `
    const getUser = await db.get(getUserIdQuery)
    const userId = getUser.userId

    const tweetAdminId = `
      SELECT user_id
      FROM tweet
      WHERE tweet_id = ${tweetId};
    `

    const admin = await db.get(tweetAdminId)
    const seeFollowerQuery = `
    SELECT *
    FROM follower 
    WHERE follower.following_user_id = ${admin.user_id}
    AND follower.follower_user_id = ${userId};
    `

    const check = await db.get(seeFollowerQuery)

    if (!check) {
      response.status(401)
      response.send('Invalid Request')
      return
    } else {
      const likeUserQuery = `
        SELECT user.username AS username
        FROM like INNER JOIN user
        ON like.user_id = user.user_id
        WHERE like.tweet_id = ${tweetId};
      `
      const likes = await db.all(likeUserQuery)
      const likesList = likes.map(each => each.username)
      response.send({
        likes: likesList,
      })
    }
  },
)

//Get replies

app.get(
  '/tweets/:tweetId/replies/',
  authenticateToken,
  async (request, response) => {
    const username = request.username
    const {tweetId} = request.params
    const getUserIdQuery = `
    SELECT user_id AS userId
    FROM  user
    WHERE username = '${username}';
    `
    const getUser = await db.get(getUserIdQuery)
    const userId = getUser.userId

    const tweetAdminId = `
      SELECT user_id
      FROM tweet
      WHERE tweet_id = ${tweetId};
    `

    const admin = await db.get(tweetAdminId)
    if (!admin) {
      response.status(401)
      response.send('Invalid Request')
    }
    const seeFollowerQuery = `
    SELECT *
    FROM follower 
    WHERE follower.following_user_id = ${admin.user_id}
    AND follower.follower_user_id = ${userId};
    `

    const check = await db.get(seeFollowerQuery)

    if (!check) {
      response.status(401)
      response.send('Invalid Request')
      return
    } else {
      const replyQuery = `
        SELECT user.name AS name,
        reply.reply AS reply
        FROM reply INNER JOIN user
        ON reply.user_id = user.user_id
        WHERE reply.tweet_id = ${tweetId};
      `
      const replys = await db.all(replyQuery)
      const list = replys.map(each => ({
        name: each.name,
        reply: each.reply,
      }))
      response.send({
        replies: list,
      })
    }
  },
)

//Get tweets user
app.get('/user/tweets/', authenticateToken, async (request, response) => {
  const username = request.username
  const getUserIdQuery = `
    SELECT user_id AS userId
    FROM  user
    WHERE username = '${username}';
    `
  const getUser = await db.get(getUserIdQuery)
  const userId = getUser.userId
  const tweetQuery = `
      SELECT tweet.tweet AS tweet, COUNT( DISTINCT like.like_id) AS likes,
      COUNT( DISTINCT reply.reply_id) AS replies,
      tweet.date_time AS dateTime
      FROM 
      tweet LEFT JOIN reply ON tweet.tweet_id = reply.tweet_id 
      LEFT JOIN like ON tweet.tweet_id = like.tweet_id
      WHERE tweet.user_id = ${userId}
      GROUP BY tweet.tweet_id;
    `
  const tweets = await db.all(tweetQuery)
  response.send(
    tweets.map(each => ({
      tweet: each.tweet,
      likes: each.likes,
      replies: each.replies,
      dateTime: each.dateTime,
    })),
  )
})

//Post a tweet

app.post('/user/tweets/', authenticateToken, async (request, response) => {
  const username = request.username
  const {tweet} = request.body
  const getUserIdQuery = `
    SELECT user_id AS userId
    FROM  user
    WHERE username = '${username}';
    `
  const getUser = await db.get(getUserIdQuery)
  const userId = getUser.userId

  const dateTime = new Date().toISOString().replace('T', ' ').slice(0, 19)

  const postQuery = `
      INSERT INTO tweet(tweet, user_id, date_time)
      VALUES ('${tweet}', ${userId}, '${dateTime}');
    `
  await db.run(postQuery)
  response.send('Created a Tweet')
})

//Delete Tweet

app.delete('/tweets/:tweetId', authenticateToken, async (request, response) => {
  const username = request.username
  const {tweetId} = request.params
  const getUserIdQuery = `
    SELECT user_id AS userId
    FROM  user
    WHERE username = '${username}';
    `
  const getUser = await db.get(getUserIdQuery)
  const userId = getUser.userId

  const getUserIdTweet = `
      SELECT tweet.user_id AS userId
      FROM tweet
      WHERE tweet.tweet_id = ${tweetId};
    `
  const userTweet = await db.get(getUserIdTweet)

  const userTweetId = userTweet.userId
  if (userId !== userTweetId) {
    response.status(401)
    response.send('Invalid Request')
  } else {
    const deleteQuery = `
        DELETE 
        FROM tweet
        WHERE tweet.tweet_id = ${tweetId};
      `
    await db.run(deleteQuery)
    response.send('Tweet Removed')
  }
})

module.exports = app
