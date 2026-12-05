# -------------------- Setup process + WorkFlow --------------------
# ------------------------------------------------------------------
--> npm init, npm i express@4
--> Setup API Endpoints (GET, POST, PATCH, DELETE Requests)
--> @routes folder files: Declare Routes, import Controllers, assign controller functions to routes.
--> @app.js: Implement serving static files (serving files from a folder, not from a route, ex, CommonJS:): 
   app.use(express.static(`${__dirname}/public`));
   ex (ES6 Modules):
      1. @package.json: "type": { "module"}
      2. @app.js: import url from 'url';
         const __filename = url.fileURLToPath(import.meta.url);
         const __dirname = path.dirname(__filename);
--> Setup environment Variables: 
   - Create .env (.env.local.example, include @.gitignore) file, 
   - @package.json: node --env-file=.env server.js, usage: (ex):const port = process.env.PORT || 3000;
--> *** Setup ESLint + Prettier (improve code quality)

## ---------- MongoDB + Mongoose ----------

--> Create and Setup Database, assign DB parameters to .env file parameters (more @/tutorials/node/mongodb)
--> Create Mongoose Schemas (@models folder)
--> Implement CRUD Operations (Create, Read, Update, Delete) in Controllers (using Mongoose Model methods)

--> Optional: Create Development data (.json files) and script (import-dev-data.js) to automatically import data to DB (using Node.js script (/dev-data))
   - CMD to import data: node --env-file=.env dev-data/data/import-dev-data.js --import
   - CMD to delete all data: node --env-file=.env dev-data/data/import-dev-data.js --delete

--> Implement Filtering, Sorting, Limiting Fields, Pagination, Aliasing
   - @utils/APIFilters.js: Create class to handle filtering, sorting, limiting fields, pagination
   - In Controllers (eventually @ handlerFactory.js central Controller file): Use APIFilters class to handle query features
--> Optional: Setup Aliasing Routes (predefined query parameters for specific routes)
   - In Routes file: Define alias routes
   - In Controllers: Create alias functions AS MIDDLEWARE (inc. next()) to set predefined query parameters
    (ex: req.query.limit = '5', req.query.sort = 'price', req.query.fields = 'name,price,duration')

--> Optional: Setup Aggregation Pipeline (Matching, Grouping, Unwinding, Projecting) for advanced data processing and statistics
   - In Controllers: Use Mongoose aggregate() method with pipeline stages. We pass an Array of
   - Example (Matching, Grouping): Tour.aggregate([ { $match: {...} },
     { $group: {_id: null // '$difficulty', avgPrice: {$avg: '$price'}, minPrice: {$min: '$price'}, maxPrice: {$max: '$price'}, numTours: {$sum: 1}, numRatings: {$sum: '$ratingsQuantity'} } }, 
     $sort: {avgPrice: 1 (ASC)/ -1 (DESC)} }  ])
   - Example (Unwinding, Projecting): Tour.aggregate([ { $unwind: '$startDates' }, // Creates one document forEach of the dates entered in the  startDates[].
     { $match: { startDates: { $gte: new Date(`${year}-01-01`), $lte: new Date(`${year}-12-31`) } } },
     // $month: In-built operator to get month from date, // $push: creates arrays  of tour names (from tour name)
     { $group: { _id: { $month: '$startDates' }, numTourStarts: { $sum: 1 }, tours: { $push: '$name' } } }, // Group by _id: month number (1-12)
     { $addFields: { month: '$_id' } }, // Add field month with value from _id
     { $project: { _id: 0 } }, // Exclude _id field
     { $sort: { numTourStarts: -1 } }, // Sort by number of tour starts DESC
     { $limit: 12 } ])

--> Virtual Properties:
   - In Mongoose Schema (@models folder): Define virtual properties using schema.virtual('propertyName').get(function(next) // post(function(doc, next)) {  });
   - Example: tourSchema.virtual('durationWeeks').get(function() { return this.duration / 7; });
   - toJSON: { virtuals: true }, toObject: { virtuals: true }  in Schema options to include virtuals in outputs
   - Do NOT use virtual properties in queries (Mongoose does not support querying virtuals)!!!

--> Middleware:
   - Document Middleware: pre('save') (use case: slugify, hashing passwords), post('save') for operations before/after saving - creating documents (only save() and create()).
   - Query Middleware: pre('find'), pre('findOne'), pre(/^find/, function (next) {..}), post(/^find/, function(docs, next) {..}),  for operations before/after executing queries
   - Aggregation Middleware: pre('aggregate') for operations before executing aggregation pipelines
     example: tourSchema.pre('aggregate', function (next) { this.pipeline().unshift({ $match: { secretTour: { $ne: true } } }); next();});

--> Implement Data Validation (built-in +/or custom validators) in Mongoose Schemas
   - Built-in Validators: required, unique, min, max, minlength, maxlength, enum, match (regex)
   - Custom Validators: In Schema definition, use validate: { validator: function(value) { return true/false; }, message: 'Error message' }
      - Example: priceDiscount: { type: Number, validate: { validator: function(value) { return value < this.price; }, message: 'Discount price ({VALUE}) should be below regular price' } }
      - Optional: Validator package (npm i validator)for advanced validation
         - Example: isAlpha, isEmail, isURL, etc.) Example: email: { type: String, validate: [validator.isEmail, 'Please provide a valid email'] }
## ---------- END MongoDB + Mongoose ----------
## -------------- *** Error Handling --------------

- Handling Unhandled routes (all HTTP methods):
   -> @app.js, after Router definitions and assignments to routes: 
      app.all('*', (req, res, next) => { next(new AppError(`Can't find ${req.originalUrl} on this server!`, 404)); }); 
      (Whenever we pass an argument into next() -> Express will assume that argument is an error and will skip all other middlewares and go to the global error handling middleware.
- Global error handling middleware: 
   @app.js: const globalErrorHandler = require('./controllers/errorController');
            app.use(globalErrorHandler);
- Add 404 Not found Errors: if (!doc) {  return next(new AppError('No document found', 404)); }
- Create errorController.js file in controllers folder to handle errors globally:
   -> Differentiate between operational errors (trusted errors, we can predict and handle them) and programming errors (bugs in code, unknown errors)
   -> Send different error messages in development and production environments
   -> Create specific error handling functions for different error types (ex: CastError, Duplicate Fields, ValidationError, JWT errors)
   -> Use AppError class to create operational errors (const AppError = require('./../utils/appError');)
   -> Create AppError class @utils/appError.js that extends built-in Error class
   -> Catch async errors in controllers using catchAsync utility function (wrapper for async functions) @utils/catchAsync.js
   -> Errors during development: send full error details (stack trace)
   -> Errors during production: send only operational error messages, log programming/unknown errors,
      handle Invalid DB Ids, Duplicate DB fields, Mongoose Validation Errors, JWT errors (invalid or expired token) specifically
   -> Unhandled Rejections and Uncaught Exceptions: 
      @server.js: process.on('unhandledRejection', (err) => { ... }); process.on('uncaughtException', (err) => { ... });
## -------------- *** End Error Handling --------------
## ---------------- *** Authentication ----------------
- Authentication:
- Create userModel.js @models folder (Mongoose Schema + Model)
   -> Fields: name, email, photo, role, password, passwordConfirm, passwordChangedAt, passwordResetToken, passwordResetExpires
- Create authController.js @controllers folder
- Signup: Hash passwords using bcryptjs (npm i bcryptjs): @userModel.js, Document Middleware (pre('save')), save user to DB.
- JWT token:
   -> Install jsonwebtoken package (npm i jsonwebtoken), use @ authController.js. 
      (includes jwt.sign(payload, secretOrPrivateKey, [options, callback]) and jwt.verify(token, secretOrPrivateKey, [options, callback]) methods)
   - Create signToken() function in authController.js: Use jwt.sign() to create token with user id as payload
   - Create createSendToken() function in authController.js to create and send token in response
- Login: Verify user credentials, use bcryptjs to compare passwords, using a method @userModel.js: 
      userSchema.methods.verifyPassword(specifiedPassword, storedPassword) (instance method) to compare hashed passwords.
      Use it @login function @authController.js. If valid, create and send JWT token.
- Protect routes middleware: 
   1. @authController.js: create protect middleware function:
       a. Get token and check if exists, 
       b. Validate-verify token (using the jwt.verify() method), promisify decoded result, send JsonWebTokenErrors & TokenExpiredErrors to global error handler].
       c. Check if user still exists (find user @db by the decoded id from token),
       d. Check if user changed password after the token has been sent (@userModel.js: userSchema.methods.changedPasswordAfter = function(JWTTimestamp)), 
          Compare decoded iat(issued at) timestamp with passwordChangedAt timestamp @database (nned to convert stored date to timestamp).
       e. If all checks pass, grant access to protected route (attach user object to req.user and res.locals.user, call next()).
   2. @routes files: Use protect middleware to protect routes (only for logged-in users, plug it BEFORE the actual controller function)
- Postman Setup:
   -> For All  routes that have to be protected @Postman, set Authorization to Bearer Token, add token value received from login/signup response:
      -> Environments: Create new environment, add variable: url & jwt, set value to JWT token from login/signup response.
      -> @endpoint, set url to {{url}} api/...
      -> @Authorization tab, select Bearer Token, set Token value to {{jwt}}.
      -> @Scripts tab, set Post-response script: pm.environment.set("jwt", pm.response.json().token);

## -------------------------------- Authorization ----------------------------------------------- 

-> Create @authController.js restrictTo(...roles) middleware function:
      Check if req.user.role is included in roles array, if not, send 403 Forbidden error to global error handler.
-> @userModel.js: Define role field with enum validator ( ex: role: { type: String, default: 'user', enum: ['user', 'guide', 'lead-guide', 'admin']} )
-> @route files, use restrictTo middleware AFTER protect middleware to restrict access to certain routes based on user roles (ex: admin, lead-guide)
-> router.use(authController.restrictTo('admin')); // all routes after this middleware are restricted to admin only.

## -------------------------------- Password Reset Functionality -------------------------------- 
-> userRoutes.js: Create routes for forgotPassword and resetPassword:
   router.post('/forgotPassword', authController.forgotPassword);
   router.patch('/resetPassword/:token', authController.resetPassword);
-> @userModel.js: Create methods to generate password reset token:
   -> Import crypto in-built module ( const crypto = require('crypto'); )
   -> Create passwordResetToken and passwordResetExpires fields in userSchema (passwordResetToken: String, passwordResetExpires: Date).
   -> userSchema.methods.createPasswordResetToken = function() { ... }
   -> Generate random token using crypto.randomBytes(), hash it using crypto.createHash('sha256'), set passwordResetToken and passwordResetExpires fields.
-> @authController.js: Create forgotPassword and resetPassword functions:
   -> forgotPassword(): 
      -> Get user by POSTed email, generate random reset token (not JWT) using createPasswordResetToken() method:
      -> const resetToken = user.createPasswordResetToken(); await user.save({ validateBeforeSave: false }); // Deactiveate validators for other fields.
   -> Create and send Email utility @utils/email.js using nodemailer to send emails.
      -> Install nodemailer (npm i nodemailer)
      -> 1. Create a transporter (service provider or SMTP settings),
      -> 2. Create email options (from, to, subject, text, html),
      -> 3. Send email (transporter.sendMail(mailOptions)),
      -> 4. @authController.js, step 3 of forgotPassword(): 
            const resetURL = `${req.protocol}://${req.get('host')}/api/v1/users/resetPassword/${resetToken}`;
            await new MyEmail(user, resetURL).sendPasswordReset();
            -> In case of error, clear reset token fields, save user, send error to global error handler:
            user.passwordResetToken = undefined; user.passwordResetExpires = undefined; await user.save({ validateBeforeSave: false }); return next(new AppError('Error sending e-mail!!!', 500));
   -> resetPassword: 
      -> 1. Import crypto, hash (crypto) the token from req.params.token, find user by hashed token and check if passwordResetExpires > Date.now(),
         await User.findOne({ passwordResetToken: hashedToken, passwordResetExpires: { $gt: Date.now() } });
      -> 2. If token has not expired and there is a user, set the new password
      -> 3. If valid, set new password, clear reset token fields, save user, 
      user.password = req.body.password; user.passwordConfirm = req.body.passwordConfirm; user.passwordResetToken = undefined; user.passwordResetExpires = undefined; await user.save();
      -> 4. Update changedPasswordAt property for the user (handled in pre('save') middleware @userModel.js)
         userSchema.pre('save', function(next) { if (!this.isModified('password') || this.isNew) { return next(); } this.passwordChangedAt = Date.now() - 1000; next();});
      -> 5. Log user in (send JWT token): createSendToken(user, 200, req, res);

## -------------------------------- Updating current user: Password, Data - Delete - Deactivate User --------------------------------   

-> Update password for logged-in users:
   -> @authController.js: updatePassword() function:
      1. Get user from collection: const user = await User.findById(req.user.id).select('+password');
      2. Check if posted current password is correct: if (!user.verifyPassword(req.body.passwordCurrent, user.password)) { return next(new AppError('Your current password is wrong!!!!', 401));}
      3. If ok, update password:  user.password = req.body.password; user.passwordConfirm = req.body.passwordConfirm; await user.save();
         -> DO NOT use findByIdAndUpdate() as it will NOT run validators and pre-save middleware!
      4. Log user in, send JWT: createSendToken(user, 200, req, res);
      5. Create relevant route @userRoutes.js: router.patch('/updateMyPassword', authController.updatePassword);
-> Update current user data (name, email) for logged-in users:
   -> @userController.js: updateMe() function:
      1. Create error if user tries to update password: if (req.body.password || req.body.passwordConfirm) { return next(new AppError('This route is not for password updates!', 400)); }
      2. Create filterObj function to filter req.body to only allow name and email fields to be updated: 
         -> const filterObj = (obj, ...allowedFields) => { 
            const newObj = {};
            // Loop through all fields of req.body, , add them to newObj
            Object.keys(obj).forEach(el => { if (allowedFields.includes(el)) { newObj[el] = obj[el]; } }); return newObj; };
         -> @updateMe() function: const filteredBody = filterObj(req.body, 'name', 'email');
      3. Get user from collection and update: const updatedUser = await User.findByIdAndUpdate(req.user.id, filteredBody, { new: true, runValidators: true });
         -> DO NOT use save() as we are not updating password here, so pre-save middleware is not needed.
      4. Send response with updated user data.
      5. Create relevant route @userRoutes.js: router.patch('/updateMe', userController.uploadUserPhoto, userController.resizeUserPhoto, userController.updateMe);
-> Delete current user (set active flag to false):
   -> @userController.js: deleteMe() function:
      1. Set active flag to false: await User.findByIdAndUpdate(req.user.id, { active: false });
      2. Send 204 No Content response.
      3. Create relevant route @userRoutes.js: router.delete('/deleteMe', userController.deleteMe);
   -> @userModel.js: 
         1. Add active field to userSchema: active: { type: Boolean, default: true, select: false }
         2. Add Query Middleware to always find active users, and hide all non-active users:
         userSchema.pre(/^find/, async function(next) { this.find({ active: { $ne: false } }); next(); });

## -------------------------------- END Updating current user: Password, Data - Delete - Deactivate User --------------------------------       
## -------------------------------- Security -------------------------------- 

-> Send JWT via Cookies (httpOnly, secure):
   -> @authController.js: In createSendToken() function:
      1. Create cookie options: 
      const cookieOptions = { expires: new Date(Date.now() + process.env.JWT_COOKIE_EXPIRES_IN * 24 * 60 * 60 * 1000), 
                              httpOnly: true, secure: req.secure || req.headers['x-forwarded-proto'] === 'https' };
      2. Send cookie in response: res.cookie('jwt', token, cookieOptions);
      3. Remove password from output: user.password = undefined;
-> Install and setup express-rate-limit (npm i express-rate-limit) to limit repeated requests to public APIs and endpoints:
   -> @app.js: import rateLimit from 'express-rate-limit';
      const limiter = rateLimit({ max: 100, windowMs: 60 * 60 * 1000, message: 'Too many requests from this IP, please try again in an hour!' });
      app.use('/api', limiter); // Apply to all /api routes
-> Install and setup Helmet (npm i helmet) to set security HTTP headers:
   -> @app.js: import helmet from 'helmet'; app.use(helmet());
-> Data sanitization against NoSQL query injection:
   -> Install express-mongo-sanitize (npm i express-mongo-sanitize)
   -> @app.js: import mongoSanitize from 'express-mongo-sanitize'; app.use(mongoSanitize());
-> Data sanitization against XSS (Cross-site scripting attacks):
   -> Install xss-clean (npm i xss-clean)
   -> @app.js: import xss from 'xss-clean'; app.use(xss());
-> Prevent parameter pollution:
   -> Install hpp (npm i hpp)
   -> @app.js: import hpp from 'hpp';
               app.use(hpp({ whitelist: ['duration', 'ratingsQuantity', 'ratingsAverage', 'maxGroupSize', 'difficulty', 'price']})); // allow duplicate query params for these fields);

## -------------------------------- END Security --------------------------------
## ---- DATA MODELLING: EMBEDDING vs REFERENCING (parent, child, two-way) -------

-> Embedding: Example (tours - guides(users)):
   -> @tourModel.js: In tourSchema, define guides field as an array of embedded user subdocuments: guides: Array
   -> In tourSchema pre('save') middleware, embed user documents into tours:
      tourSchema.pre('save', async function(next) { const guidesPromises = this.guides.map(async id => await User.findById(id)); this.guides = await Promise.all(guidesPromises); next();});
   -> Pros: Fast read operations (no need for joins/populates), data is self-contained.
   -> Cons: Data redundancy, harder to maintain consistency, limited by document size (16MB in MongoDB).

-> Child Referencing: Example (tours - guides(users)):
   -> @tourModel.js: In tourSchema, define guides field as an array of ObjectId references to User model:
      guides: [{ type: mongoose.Schema.ObjectId, ref: 'User' }]
   Option i. In tourController.js, use populate() method to populate guide details when fetching tours:
      const tour = await Tour.findById(req.params.id).populate('guides');
   // const tour = await Tour.findById(req.params.id).populate({ path: 'guides', select: '-__v -passwordChangedAt' }); // exclude fields from populated data
   Option ii. @tourModel.js: tourSchema.pre(/^find/, function(next) {  
         this.populate({ path: 'guides', /* the field to be populated */ select: '-__v -passwordChangedAt' /* exclude fields from output results */ }); next(); });
   -> Pros: Data consistency, no redundancy, flexible relationships.
   -> Cons: Slower read operations (requires additional queries), more complex queries.

-> Parent Referencing: Example (users, tours - reviews):
   -> Create reviewModel.js @models folder,
   -> @reviewModel.js: Populate parent documents to child documents
      1. In reviewSchema, define user and tour fields as an ObjectId reference to User model:
      user: { type: mongoose.Schema.ObjectId, ref: 'User', required: [true, 'Review must belong to a user'] }  
      tour: { type: mongoose.Schema.ObjectId, ref: 'Tour', required: [true, 'Review must belong to a tour'] }  
      2. Use populate() method to populate user details when fetching reviews:
      reviewSchema.pre(/^find/, function(next) {
      this.populate({ path: 'user', /* the field to be populated */ select: 'name photo' /* include only fields from output results */  });  next(); });
   -> Populate child documents to parent documents (prefer to implement this only on getOne() functions to avoid performance issues): 
      Virtual populate tours <--> reviews (one-to-many parent referencing): Virtual property that gets populated. [!!! It is NOT persisted to the Database !!!].
      1. @tourModel.js: Define virtual property 'reviews' in tourSchema using schema.virtual() method:
         tourSchema.virtual('reviews', { ref: 'Review', foreignField: 'tour', localField: '_id' });
      2. In tourController.js, use populate() method to populate reviews when fetching a tour:
         const tour = await Tour.findById(req.params.id).populate('reviews');

-> Creating child documents on a parent document:
   -> (Nested) Route format should be: /parent/:parentId/children (ex: /tours/:tourId/reviews), /parent/:parentId/children/childId (ex: /tours/:tourId/reviews/:reviewId)
   -> In reviewController.js, setTourUserIds middleware to set tour and user ids in req.body before creating a review:
         exports.setTourUserIds = (req, res, next) => { if (!req.body.tour) req.body.tour = req.params.tourId; if (!req.body.user) req.body.user = req.user.id; next(); };
   -> Use this middleware in reviewRoutes.js before createReview controller:
         router.post('/', authController.protect, reviewController.setTourUserIds, reviewController.createReview);

## ----- Nested Routes ----- 
-> Nested Routes with Express Router and mergeParams option:
   1. Parent router, @tourRoutes.js, mount ReviewRouter (child) on TourRouter (parent) for nested routes:
      const reviewRouter = require('./../routes/reviewRoutes'); router.use('/:tourId/reviews', reviewRouter); 
   2. Child router, @reviewRoutes.js, set mergeParams: true in express.Router() to access tourId from req.params:
      const router = express.Router({ mergeParams: true });

-> Nested POST routes handling (ex: POST tours/:tourId/reviews):
   -> In Child Controller (reviewController.js): add middleware to create Reviews on Tours (POST /tours/:tourId/reviews):   
      exports.setTourUserIds = (req, res, next) => {
         if (!req.body.user) { req.body.user = req.user.id; }
         if (!req.body.tour) { req.body.tour = req.params.tourId; }
         next(); };
   -> Declare it as a separate middleware @routes/reviewRoutes.js:
      router.route('/').post(authController.restrictTo('user', 'admin'), reviewController.setTourUserIds, reviewController.createReview);

-> Nested GET routes handling (ex: GET tours/:tourId/reviews):
   -> In Child Controller (reviewController.js): add middleware to get All Reviews by Tour (GET /tours/:tourId/reviews):
      exports.setTourIdFilter = (req, res, next) => {
         if (req.params.tourId) req.idFilter = { tour: req.params.tourId };
         next(); };
   -> Declare it as a separate middleware @routes/reviewRoutes.js:
      router.route('/').get(reviewController.setTourIdFilter, reviewController.getAllReviews);
## ----- END Nested Routes ----- 

-> Improving read performance with indexing: (ex: for tours and reviews)
   -> tourSchema.index({ price: 1, ratingsAverage: -1 });
      tourSchema.index({ slug: 1 });
   -> reviewSchema.index({ tour: 1, user: 1 }, { unique: true }); // Prevent duplicate reviews by the same user for the same tour.

-> Calculate average Rating on Tours:
   -> @reviewModel.js: Create static method calcAverageRatings(tourId) to calculate avgRating and ratingsQuantity for a tour:
      reviewSchema.statics.calcAverageRatings = async function(tourId) { ... }
   -> Use aggregation pipeline to calculate avgRating and ratingsQuantity.
   -> Call calcAverageRatings() method after saving a review (post 'save' document middleware) and after updating/deleting a review (post 'findOneAnd' query middleware).
   -> @tourModel.js: Update ratingsAverage and ratingsQuantity fields in tourSchema accordingly.
## ------------------------------------------- PUG -------------------------------------------

1. npm i pug
2. @app.js, declare template engine (below (const app = express();))   
    app.set('view engine', 'pug');
    app.set('views', path.join(__dirname, 'views'));
3. Base route: router.get('/', (req, res, next) => { res.status(200).render('overview', { ... data here ...}); } ); // overview: views/overview.pug
4. Setup base.pug ( li: a(href='#') About )
5. Including files into pug templates: ex: include _header (views/_header.pug).
5. Extending base template with blocks:
   a. @base.pug: block content (whatever is written below this is (intentation needed) overwritten by block content of overview.pug)
   b. @overview.pug: extends base
                     block content (whatever is written below this (intentation needed) overwrites block content of base.pug)
7. Create viewRoutes.js, mount it viewRouter: app.use('/', viewRouter);
8. Create viewsController.js, import it @viewroutes.js
9. Create viewsController functions: 1. Get Data from collections, 2. Build template, 3. Render template using data from 1.
   -> Loops (examples): 1. each tour in tours, intented code below
                           img.card__picture-img(src=`/img/tours/${tour.imageCover}` , alt=`${tour.name}`)
                           h3= tour.name // h3= `${tour.duration}-day tour`
                           span= tour.startDates[0].toLocaleString('en-us', {month: 'long', year: 'numeric'}) // Format dates

                        2. - const paragraphs = tour.description.split('\n');
                           each p in paragraphs
                                 p.description__text= p

                        3. each img, i in tour.images
                           .picture-box
                              img.picture-box__img(class=`picture-box__img--${i+1}` src=`/img/tours/${img}`, alt=`The Park Camper Tour ${i+1}`)
                        4. each star in [1,2,3,4,5]
                              svg.reviews__star(class=`reviews__star--${review.rating >= star ? 'active' : 'inactive'}`)
                                 use(xlink:href='/img/icons.svg#icon-star')
   -> Mixins (ex.): mixin overviewBox(label, text, icon)
                        .overview-box__detail
                           svg.overview-box__icon
                              use(xlink:href=`/img/icons.svg#icon-${icon}`)
                           span.overview-box__label=label
                           span.overview-box__text=text 
                     -> Usage: +overviewBox('Next date', date, 'calendar')
                               +overviewBox('Difficulty', tour.difficulty, 'trending-up')
                               +overviewBox('Participants', `${tour.maxGroupSize} people`, 'user')
                               +overviewBox('Rating', `${tour.ratingsAverage} / 5`, 'star')

                     mixin overviewBox(label, text, icon)
                        .overview-box__detail
                           svg.overview-box__icon
                              use(xlink:href=`/img/icons.svg#icon-${icon}`)
                           span.overview-box__label=label
                           span.overview-box__text=text
                     -> Usage: each review in tour.reviews
                                  +reviewCard(review)
   -> Conditional renderring: - if (guide.role === 'lead-guide')
                                span.overview-box__label Lead guide
                              - if (guide.role === 'guide')
                                span.overview-box__label Tour guide
10. Use API with Templates (ex.):
   1. Without Vue: Create public/js folder. Create public/js/index.js and public/js/login.js
   2. npm i axios
   3. a. @index.js: /* eslint-disable */
      import '@babel/polyfill';
      import { login, logout } from './login';
      // DOM ELEMENTS
      const loginForm = document.querySelector('.form--login');
      const logoutBtn = document.querySelector('.nav__el--logout');
      if (loginForm) {
         loginForm.addEventListener('submit', e => {
            e.preventDefault();
            const email = document.getElementById('email').value;
            const password = document.getElementById('password').value;
            login(email, password);
         });
      }
      if (logoutBtn) {
         logoutBtn.addEventListener('click', logout);
         }
      b. @login.js: /* eslint-disable */
      import axios from 'axios';
      import { showAlert } from './alert';
      export const login = async (email, password) => {
         try {
            const res = await axios({ method: 'POST', url: '/api/v1/users/login', data: { email, password } });
            if (res.data.status === 'success') { showAlert('success', 'Logged in successfully!'); window.setTimeout(() => { location.assign('/'); }, 1500); } // Redirect after 1.5sec.
         }  catch (err) { showAlert('error', err.response.data.message); } // As specified @axios Documentation
      };

      export const logout = async () => {
      try {
            const res = await axios({ method: 'GET', url: '/api/v1/users/logout' });
            if (res.data.status === 'success') location.reload(true); // Redirect same page
         }  catch (err) { showAlert('error', 'Error logging out. Please try again!'); }
      };
   4. npm i cookie-parser, @app.js: const cookieParser = require('cookie-parser'); app.use(cookieParser()); 
      // Parses the Cookie header from incoming requests and populates req.cookies with an object containing the cookies
   5. -> @authController.js, protect function:   if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) { token = req.headers.authorization.split(' ')[1]; }
                                                 else if (req.cookies.jwt) { token = req.cookies.jwt; }
      -> @authController.js, create isLoggedIn() middleware function:
         -> Check if there is a jwt token @res.cookies, verify token, check if user still exists (get current User), 
            check if user changed password, grant access, assign current User to res.locals.user (every pug template has access to res.locals)
      -> isLoggedIn() will be used only for renderred pages - view Routes as middleware.
      -> @authController.js,  create logout():
                              exports.logout = catchAsync(async (req, res, next) => { 
                              res.cookie('jwt', 'loggedout', { expires: new Date(Date.now() + 10 * 1000), httpOnly: true }); // set token expiration date to 10 sec.
                              res.status(200).json({ status: 'success' }); });
      -> @userRoutes.js: router.get('/logout', authController.logout); 
   6. @views/_header.pug:  nav.nav.nav--user 
                              if user
                                 a.nav__el.nav__el--logout Log out
                                 a.nav__el(href='/me')
                                 img.nav__user-img(src=`/img/users/${user.photo}` alt=`Photo of ${user.name}`)
                                 span= user.name.split(' ')[0]
                              else
                                 a.nav__el(href='/login') Log in 
                                 a.nav__el.nav__el--cta(href='/signup') Sign up
   7. i.   *** Install tool like Parcel (Vite?): npm i parcel-bundler@1 -D
      ii.  @package.json: "scripts" : { ..., "watch:js": "parcel watch ./public/js/index.js --out-dir ./public/js --out-file bundle.js --public-url /js",
                                          "build:js": "parcel build ./public/js/index.js --out-dir ./public/js --out-file bundle.js --public-url /js" }
      iii. @views/base.pug: script(src='/js/bundle.js')
      iv.  npm run watch:js // creates public/js/bundle.js file
      v.   index.js structure: Import other .js modules, declare DOM elements, conditional code run for each DOM element (if exists @page renderring).
   8. Renderring Error pages:
         1. @errorController.js: handle Errors conditionally, whether they come from an /api route or a renderred page:
         -> sendErrorDev():  if (req.originalUrl.startsWith('/api')) { ... } return res.status(err.statusCode).render('error', { title: 'Something went wrong!', msg: err.message });
         -> sendErrorProd(): if (req.originalUrl.startsWith('/api')) { ... } if (err.isOperational) { return res.status(err.statusCode).render('error', { title: 'Something went wrong!', msg: err.message }); }                                                                                       
                                                                                                      return res.status(err.statusCode).render('error', { title: 'Something went wrong!', msg: 'Please try again later!' });
         2. @views/error.pug: extends base
                              block content 
                              main.main
                                 .error
                                    .error__title
                                    h2.heading-secondary.heading-secondary--error Uh oh! Something went wrong!   
                                    h2.error__emoji 😢 🤯
                                    .error__msg= msg
## ------------------------------------------- END PUG -------------------------------------------
## ------------------------------------------- IMAGE UPLOADS -------------------------------------------

1. npm i multer
2. @userController.js: 
   i.    const multer = require('multer'); 
   
   ii.   Create multerStorage() (Save file to disk):
            const multerStorage = multer.diskStorage({ destination: (req, file, cb) => { cb(null, 'public/img/users'); },
                                                       filename: (req, file, cb) => { const ext = file.mimetype.split('/')[1]; cb(null, `user-${req.user.id}-${Date.now()}.${ext}`); }
                                                    });
   ii-b. Create multerStorage() (Save file to memory): const multerStorage = multer.memoryStorage();
   iii.  Create multerFilter: (Control which files are accepted):
            const multerFilter = (req, file, cb) => {
               if (file.mimetype.startsWith('image')) { cb(null, true); } 
               else { cb(new AppError('Not an image! Please upload only images!', 400), false); }
               };
   iv.   const upload = multer({ storage: multerStorage, fileFilter: multerFilter });
   v.    @updateMe(): Add code to append photo file to req.body (filtered):  if (req.file) filteredBody.photo = req.file.filename;
   vi.    exports.uploadUserPhoto = upload.single('photo');
3. @Postman: @ uploadMe route, set form-data, key: photo, value: <upload photo here...>
4. (Optional: Resize photo after uploading image and saving it to the memory - not to the disc!):
   i. npm i sharp; const sharp = require('sharp');
   ii. exports.resizeUserPhoto = catchAsync(async (req, res, next) => {
         if (!req.file) return next();
         req.file.filename = `user-${req.user.id}-${Date.now()}.jpeg`;
         await sharp(req.file.buffer).resize(500, 500).toFormat('jpeg').jpeg({ quality: 90 }).toFile(`public/img/users/${req.file.filename}`); //Get image from memory
         next();
         });

-> Add Image Uploads to Form:
   1. @account.pug: input.form__upload(type='file', accept='image/*', id='photo', name='photo')
   2. @public/js/index.js:   
      userDataForm.addEventListener('submit', e => {
         e.preventDefault(); const form = new FormData();
         form.append('name', document.getElementById('name').value);
         form.append('email', document.getElementById('email').value);
         form.append('photo', document.getElementById('photo').files[0]);
         updateSettings(form, 'data');
   });

-> Upload multiple Images:
   - UPLOAD MULTIPLE IMAGES IN THE SAME FIELD: upload.array('photos')
   - UPLOAD MULTIPLE IMAGES IN MORE THAN ONE FIELDS:
      exports.uploadTourImages = upload.fields([ { name: 'imageCover', maxCount: 1 }, { name: 'images', maxCount: 3 } ]);
   (Optional: Resize photos after uploading and saving to the memory - not to the disc!):
## ------------------------------------------- END IMAGE UPLOADS -------------------------------------------
## ------------------------------------------- EMAIL HANDLER -------------------------------------------

1. @utils/email.js: Create Email Class 
   (includes: constructor, where we specify generic mail options, newTransport() (for different environments), 
      async send(template, subject) generic fn, ex (for various email sending options): async sendWelcome() { await this.send('welcome', 'Welcome to the Natours Family!'); } ).
   -> npm i html-to-text, const pug= require('pug').
2. Create pug templates, (need to use tables for formatting):
   i.   Create generic style file to include at base email template (_style.pug)
   ii.  Create baseEmail.pug
   iii. Create ex: welcome.pug, passwordReset.pug (extends baseEmail block content ...)
   iv. Use at Controllers (ex: authController.js):
      -> const MyEmail = require('./../utils/email');
      -> @signup(): const url = `${req.protocol}://${req.get('host')}/me`; await new MyEmail(newUser, url).sendWelcome();
      -> @forgotPassword(): const resetURL = `${req.protocol}://${req.get('host')}/api/v1/users/resetPassword/${resetToken}`; await new MyEmail(user, resetURL).sendPasswordReset();



(***: Need updating to modern ways of setup)
## ------------------------------------------- GITHUB -------------------------------------------

-> Global setup: @cli: git config --global user.name "Chris Vasdaris" git config --global user.email "cvasdaris@gmail.com"
-> Create a new repository: git init
-> Create .gitignore file and declare all files that shuould not be pushed to Github
-> Commit files to the repoitory:
   1. Add the files to staging area: git add -A (all files)
   2. Commit files to the repository; git commit -m "<Commit message>"
   -> Whenever significant changes have been made to a project, a new commit has to be made.
   -> Whenever changes have been made: git add -A git commit -m "<Commit other message>"
-> Create remote branch (@Github): git remote add origin https://github.com/...git (create remote branch with name:origin at url: http://...)
-> Push local branch to a remote branch (Github): git push origin master (copy files from local branch (master) to remote branch (origin).
-> Pull from github to a new computer: git pull origin master
-> Create Readme.md

## ------------------------------------------- PREPARE FOR DEPLOYMENT -------------------------------------------

1. npm i compression, app.use(compression()); (before router declarations)
2. Remove all console.log statements
3. Modify all locally declared urls, convert all to relative paths (ex: url: 'http://127.0.0.1/api/users' -> '/api/users')
4. Create all our JS code into a final bundle:
   npm run build:js ("build:js": "parcel build ./public/js/index.js --out-dir ./public/js --out-file bundle.js --public-url /js")
   -> Creates a compressed public/js/bundle.js file




## -------------------------------------------------------------------------------------------------------------------------------------------




## PostgreSQL version (2026-12-04)

The app now stores its data in a local PostgreSQL database through Prisma 7 instead of MongoDB/Mongoose. The notes above describe the MongoDB version as built in the course; the MongoDB code is kept in `C:\Claude Code\Natours_db_mongo_backup`. What changed and how to run it: see CLAUDE.md (Commands, Architecture). In short: create a local database `natours`, set `DATABASE_URL` in `.env`, run `npm run db:migrate` and then `npm run db:seed`.

## TypeScript + Zod version (2026-12-04)

The server is now strict TypeScript with ES modules (`"type": "module"`), run directly by `node --import tsx` (no build step). Request bodies, URL parameters, query values and the environment are checked with Zod (`schemas/`); the error messages are the same as before. The browser code in `public/js` is still plain JavaScript bundled by Parcel 1. The plain-JavaScript version is kept in `C:\Claude Code\Natours_db_js_backup`. Design: `docs/superpowers/specs/2026-12-04-typescript-zod-design.md`.

- File names: every `.js` file of the server is now `.ts` (`app.ts`, `server.ts`, `controllers/*.ts`, ...); relative imports end in `.js` (the NodeNext rule; tsx finds the `.ts` file).
- Validation: `schemas/fields.ts` (shared field checks), `schemas/tour.ts`, `user.ts`, `review.ts`, `booking.ts`; `utils/validation.ts` `parseOrThrow()` turns a failed parse into the old "Invalid input data: …" 400. The schema keys are the allowlist (unknown fields are dropped), so `utils/filterObj.js` is gone.
- Commands: `npm run typecheck`, `npm run lint` (ESLint 9 + typescript-eslint), `npm run format` (Prettier 3), `npm test`.

## ---------- Admin panel (`/admin`) ----------

- Who: only users with the role `admin` (sign in at `/login`, then open `/admin`). Anonymous visitors go to the login page, other roles get a 403 page.
- Pages: Dashboard, Tours (own edit page), Users, Reviews, Bookings. Lists have search, filters and paging; users, reviews and bookings are created and edited in a dialog.
- API: `/api/v1/admin/...` (users, tours, reviews, bookings, stats). Unlike the public API it also shows deactivated users, secret tours and reviews of secret tours. Every route checks `protect` + `restrictTo('admin')` on the server; the pages alone protect nothing.
- Safety rules: an admin cannot delete, demote or deactivate their own account, and the last active admin cannot be removed. Deleting a user or tour also deletes their reviews and bookings (database cascade), so the confirmation says so.
- Code: `routes/adminRoutes.ts`, `controllers/adminController.ts`, `views/admin/*.pug`, `public/admin/js/*.js` (plain ES modules, no Parcel build). Design mockups: `docs/admin-mockups/`.

## ---------- Bookings with Stripe, My reviews, Billing (2026-12-05) ----------

Users can now pay for a tour and the account area has working "My reviews" and "Billing" pages.

**Booking a tour (Stripe Checkout)**
- On a tour page a logged-in user clicks **Book tour now!**. The browser calls `GET /api/v1/bookings/checkout-session/:tourId` (`bookingController.getCheckoutSession`). The server takes the price from the database (never from the browser), creates a Stripe Checkout session and answers with Stripe's payment URL; `public/js/stripe.js` only redirects there (no Stripe.js script and no publishable key are needed).
- A tour can be booked once per user: the checkout answers 409 "You have already booked this tour", and the tour page shows a disabled **Already booked** button.
- The booking is created ONLY by Stripe's webhook, `POST /api/v1/bookings/webhook` (`bookingController.webhookCheckout`). It is registered in `app.ts` before `express.json` (it needs the raw body to check the signature with `STRIPE_WEBHOOK_SECRET`) and before the rate limiter. Stripe may send an event twice, so the booking is idempotent: the table has a unique `stripe_session_id` and a unique (tour, user) pair (migration `20261204120000_booking_stripe_unique`). If the tour or user was deleted during payment, or a user pays twice, the problem is logged and the payment needs a manual refund. A paid amount that differs from the tour price is logged, the booking is still made.
- After paying, Stripe sends the user to `/my-tours?payment=success`, which shows a "Payment received" message (the webhook can arrive a moment later, so reload if the tour is missing).

**Testing it locally (test keys only)**
1. `stripe login`, then in a second terminal `stripe listen --forward-to localhost:3000/api/v1/bookings/webhook`. It prints a `whsec_...` value.
2. In `.env`: `STRIPE_WEBHOOK_SECRET=whsec_...`, `STRIPE_SECRET_KEY=sk_test_...`, `BASE_URL=http://localhost:3000`. The server refuses to start if either Stripe variable is missing (`config/env.ts`).
3. `npm run dev`, log in as a normal user, book a tour and pay with card `4242 4242 4242 4242` (any future expiry, any CVC).

**My reviews (`/my-reviews`)**
- A user can only review a tour they have booked: `reviewController.checkTourBooked` runs before the review is created (admins are exempt) and answers 403 "You can only review tours you have booked".
- The page (`viewsController.getMyReviews`, `views/myReviews.pug`, `public/js/reviews.js`) shows the user's own reviews with the tour name, with Edit and Delete, and below them "Tours you can review" (booked tours without a review) with a rating and text form. It uses the normal review API (`POST /api/v1/reviews`, `PATCH` and `DELETE /api/v1/reviews/:id`); the server checks ownership and the booking again.

**Billing (`/billing`)**
- Lists the user's bookings (date, tour, amount, paid status) and the total paid (`viewsController.getBilling`, `views/billing.pug`, `Booking.findForUser`).

**Account menu**
- The side menu is shared by the account pages in `views/_accountNav.pug` (Settings, My bookings, My reviews, Billing, plus the admin links for admins).

**Also in this round:** the admin tour form now loads guides and lead guides with two requests (the `hpp` middleware keeps only the last value of a repeated query parameter, so one request lost the plain guides); the 20 duplicate seed bookings were removed before the unique migration; the map popup no longer shows "undefined" for stops without a day or description.

Not built (on purpose): refunds, cancelling a booking, choosing a tour start date, a booking confirmation email.
